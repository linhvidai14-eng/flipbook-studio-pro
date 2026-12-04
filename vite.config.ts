import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'

function escapeSsmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function splitTextChunks(text: string, maxLen = 520): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const chunks: string[] = []
  let remaining = clean

  while (remaining.length > maxLen) {
    let splitIdx = -1
    for (const sep of ['. ', '! ', '? ', '… ', '; ', ': ', ', ', ' ']) {
      const idx = remaining.lastIndexOf(sep, maxLen)
      if (idx > Math.min(40, maxLen * 0.25)) {
        splitIdx = idx + sep.length
        break
      }
    }
    if (splitIdx === -1) splitIdx = maxLen
    chunks.push(remaining.slice(0, splitIdx).trim())
    remaining = remaining.slice(splitIdx).trim()
  }
  if (remaining) chunks.push(remaining)
  return chunks
}

// Reuse persistent MsEdgeTTS connections per voice to avoid rapid-reconnect throttling
const edgeClientPool = new Map<string, MsEdgeTTS>()

async function getPooledEdgeClient(voiceName: string): Promise<MsEdgeTTS> {
  let client = edgeClientPool.get(voiceName)
  if (!client) {
    client = new MsEdgeTTS()
    edgeClientPool.set(voiceName, client)
  }
  await Promise.race([
    client.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error('EdgeTTS metadata timeout')), 5500)
    ),
  ])
  return client
}

// Synthesize crisp Microsoft Edge Neural TTS MP3 (vi-VN-HoaiMyNeural, vi-VN-NamMinhNeural, etc.)
async function synthesizeEdgeNeural(
  text: string,
  voiceName: string,
  rateNumber = 1.14
): Promise<Buffer> {
  const chunks = splitTextChunks(text, 750)
  const audioBuffers: Buffer[] = []
  const safeRateNum = Math.max(0.7, Math.min(1.6, Number(rateNumber) || 1.14))
  const ratePct = Math.round((safeRateNum - 1) * 100)
  const safeRateStr = `${ratePct >= 0 ? '+' : ''}${ratePct}%`

  let lastErr: unknown
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const tts = await getPooledEdgeClient(voiceName)
      audioBuffers.length = 0

      for (const chunk of chunks) {
        const escaped = escapeSsmlText(chunk)
        if (!escaped) continue
        const { audioStream } = tts.toStream(escaped, {
          rate: safeRateStr,
          pitch: '+0Hz',
          volume: '+0%',
        })

        const partBufs: Buffer[] = []
        await Promise.race([
          (async () => {
            for await (const c of audioStream) {
              partBufs.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
            }
          })(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('EdgeTTS chunk timeout')), 9500)
          ),
        ])
        audioBuffers.push(Buffer.concat(partBufs))
      }

      const combined = Buffer.concat(audioBuffers)
      if (combined.length < 256) throw new Error('Empty EdgeTTS audio')
      return combined
    } catch (err) {
      lastErr = err
      // Reset broken socket in pool before retry
      const broken = edgeClientPool.get(voiceName)
      if (broken) {
        try {
          broken.close()
        } catch {
          // ignore
        }
        edgeClientPool.delete(voiceName)
      }
      await new Promise((r) => setTimeout(r, 300))
    }
  }
  throw lastErr
}

async function synthesizeGoogleTtsMp3(text: string, lang: string): Promise<Buffer> {
  const tl = lang || 'vi'
  const parts = splitTextChunks(text, 175)
  const buffers: Buffer[] = []

  for (const part of parts) {
    const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
      tl
    )}&q=${encodeURIComponent(part)}`
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      },
    })
    if (!res.ok) {
      throw new Error(`Google TTS HTTP ${res.status}`)
    }
    const arr = await res.arrayBuffer()
    buffers.push(Buffer.from(arr))
  }
  return Buffer.concat(buffers)
}

function flipbookTtsPlugin(): Plugin {
  return {
    name: 'flipbook-neural-tts-api',
    configureServer(server) {
      // Primary Neural TTS endpoint (Microsoft Edge Neural first -> Google Neural fallback)
      server.middlewares.use('/api/tts', async (req, res, next) => {
        if (req.method !== 'POST') return next()
        try {
          const chunks: Buffer[] = []
          for await (const c of req) {
            chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            text?: string
            lang?: string
            voice?: string
            rate?: number
            pitchHz?: number
            preferEngine?: 'auto' | 'edge' | 'google'
          }

          const text = (body.text || '').trim().slice(0, 8000)
          if (!text) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Thiếu văn bản cần đọc' }))
            return
          }

          const lang = body.lang || 'vi'
          const voice = body.voice || 'vi-VN-HoaiMyNeural'
          const rate = typeof body.rate === 'number' ? body.rate : 1.12

          let audioBuf: Buffer | null = null
          let usedEngine = 'edge-neural'
          let edgeErrMsg = ''

          if (body.preferEngine !== 'google') {
            try {
              audioBuf = await synthesizeEdgeNeural(text, voice, rate)
              usedEngine = 'edge-neural'
            } catch (e) {
              edgeErrMsg = e instanceof Error ? e.message : String(e)
              console.warn('[FlipBook TTS] EdgeTTS fallback:', edgeErrMsg)
              audioBuf = null
            }
          }

          if (!audioBuf) {
            audioBuf = await synthesizeGoogleTtsMp3(text, lang)
            usedEngine = 'google-neural'
          }

          res.statusCode = 200
          res.setHeader('Content-Type', 'audio/mpeg')
          res.setHeader('X-TTS-Engine', usedEngine)
          if (edgeErrMsg) res.setHeader('X-TTS-Fallback-Reason', edgeErrMsg.slice(0, 140))
          res.setHeader('Cache-Control', 'no-store')
          res.end(audioBuf)
        } catch (err) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Lỗi tổng hợp giọng đọc',
            })
          )
        }
      })

      // Local Open-Source Voice Clone Server proxy (VieNeu-TTS / Fish-Speech / F5-TTS / ElevenLabs)
      server.middlewares.use('/api/voice-clone', async (req, res, next) => {
        if (req.method !== 'POST') return next()
        try {
          const chunks: Buffer[] = []
          for await (const c of req) {
            chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            provider: 'custom-local' | 'elevenlabs'
            endpointUrl?: string
            apiKey?: string
            text: string
            refAudioBase64: string
            refAudioMime?: string
            refTranscript?: string
            voiceName?: string
          }

          if (body.provider === 'elevenlabs') {
            if (!body.apiKey) throw new Error('Thiếu ElevenLabs API Key')
            // Step 1: Instant Voice Clone via ElevenLabs /v1/voices/add
            const audioBytes = Buffer.from(body.refAudioBase64, 'base64')
            const form = new FormData()
            form.append('name', body.voiceName || 'FlipBook Personal Voice')
            form.append(
              'files',
              new Blob([audioBytes], { type: body.refAudioMime || 'audio/wav' }),
              'sample.wav'
            )

            const addRes = await fetch('https://api.elevenlabs.io/v1/voices/add', {
              method: 'POST',
              headers: { 'xi-api-key': body.apiKey },
              body: form,
            })
            if (!addRes.ok) {
              throw new Error(`ElevenLabs Clone lỗi (${addRes.status}): ${await addRes.text()}`)
            }
            const added = (await addRes.json()) as { voice_id: string }
            const voiceId = added.voice_id

            try {
              // Step 2: Synthesize expressive multilingual Vietnamese speech
              const ttsRes = await fetch(
                `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
                {
                  method: 'POST',
                  headers: {
                    'xi-api-key': body.apiKey,
                    'Content-Type': 'application/json',
                    Accept: 'audio/mpeg',
                  },
                  body: JSON.stringify({
                    text: body.text,
                    model_id: 'eleven_multilingual_v2',
                    voice_settings: {
                      stability: 0.42,
                      similarity_boost: 0.85,
                      style: 0.55,
                      use_speaker_boost: true,
                    },
                  }),
                }
              )
              if (!ttsRes.ok) {
                throw new Error(`ElevenLabs TTS lỗi (${ttsRes.status})`)
              }
              const mp3 = Buffer.from(await ttsRes.arrayBuffer())
              res.statusCode = 200
              res.setHeader('Content-Type', 'audio/mpeg')
              res.setHeader('X-TTS-Engine', 'elevenlabs-clone')
              res.end(mp3)
            } finally {
              // Clean up temporary voice slot so user doesn't hit ElevenLabs voice limit
              fetch(`https://api.elevenlabs.io/v1/voices/${voiceId}`, {
                method: 'DELETE',
                headers: { 'xi-api-key': body.apiKey },
              }).catch(() => {})
            }
            return
          }

          // Custom Local Open-Source Voice Clone Server (VieNeu-TTS / Fish-Speech / F5-TTS REST API)
          if (!body.endpointUrl) {
            throw new Error('Vui lòng nhập địa chỉ máy chủ VieNeu-TTS / F5-TTS / Fish-Speech cục bộ')
          }
          const forwardRes = await fetch(body.endpointUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: body.text,
              reference_audio_base64: body.refAudioBase64,
              reference_text: body.refTranscript || '',
              language: 'vi',
            }),
          })
          if (!forwardRes.ok) {
            throw new Error(`Máy chủ Voice Clone phản hồi lỗi (${forwardRes.status})`)
          }
          const outBuf = Buffer.from(await forwardRes.arrayBuffer())
          res.statusCode = 200
          res.setHeader(
            'Content-Type',
            forwardRes.headers.get('content-type') || 'audio/wav'
          )
          res.setHeader('X-TTS-Engine', 'local-voice-clone')
          res.end(outBuf)
        } catch (err) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Lỗi nhân bản giọng nói',
            })
          )
        }
      })

      // FPT.AI Genuine 3-Region Vietnamese TTS proxy (Bắc: banmai/leminh, Trung: myan/giahuy, Nam: lannhi/minhquang)
      server.middlewares.use('/api/fpt-tts', async (req, res, next) => {
        if (req.method !== 'POST') return next()
        try {
          const chunks: Buffer[] = []
          for await (const c of req) {
            chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            apiKey?: string
            voice?: string
            speed?: number
            text?: string
          }
          if (!body.apiKey?.trim()) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Thiếu FPT.AI API Key' }))
            return
          }
          const text = (body.text || '').trim().slice(0, 4800)
          const fptSpeed = Math.max(-3, Math.min(3, Math.round(((body.speed ?? 1.05) - 1) * 5)))
          const initRes = await fetch('https://api.fpt.ai/hmi/tts/v5', {
            method: 'POST',
            headers: {
              'api-key': body.apiKey.trim(),
              voice: body.voice || 'banmai',
              speed: String(fptSpeed),
              'Content-Type': 'text/plain; charset=utf-8',
            },
            body: text,
          })
          const initJson = (await initRes.json()) as {
            error?: number
            async?: string
            message?: string
          }
          if (!initRes.ok || initJson.error !== 0 || !initJson.async) {
            throw new Error(initJson.message || `FPT.AI TTS lỗi (${initRes.status})`)
          }

          // Poll async audio URL cleanly until FPT finishes rendering MP3 (typically 1-3s)
          let audioBuf: Buffer | null = null
          for (let tries = 0; tries < 14; tries++) {
            await new Promise((r) => setTimeout(r, tries === 0 ? 700 : 850))
            const poll = await fetch(initJson.async)
            if (poll.ok) {
              const arr = await poll.arrayBuffer()
              if (arr.byteLength > 512) {
                audioBuf = Buffer.from(arr)
                break
              }
            }
          }
          if (!audioBuf) {
            throw new Error('FPT.AI đang xử lý quá lâu, vui lòng thử lại.')
          }
          res.statusCode = 200
          res.setHeader('Content-Type', 'audio/mpeg')
          res.setHeader('X-TTS-Engine', `fpt-ai-${body.voice || 'banmai'}`)
          res.end(audioBuf)
        } catch (err) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Lỗi kết nối FPT.AI TTS',
            })
          )
        }
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), flipbookTtsPlugin()],
  optimizeDeps: {
    exclude: ['pdfjs-dist'],
  },
  server: {
    proxy: {
      '/api/gtranslate': {
        target: 'https://translate.googleapis.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/gtranslate/, ''),
      },
    },
  },
})
