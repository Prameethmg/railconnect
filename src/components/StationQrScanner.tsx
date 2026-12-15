import { useEffect, useRef, useState } from 'react'
import { Camera, ImageUp, X } from 'lucide-react'

function extractStationToken(value: string) {
  const raw = value.trim()
  const valid = /^[A-Za-z0-9_-]{43}$/
  if (valid.test(raw)) return raw
  try {
    const token = new URL(raw, window.location.origin).searchParams.get('token')
    return token && valid.test(token) ? token : null
  } catch {
    return null
  }
}

async function decodeQrImage(source: HTMLVideoElement | ImageBitmap) {
  const { default: decode } = await import('jsqr')
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height
  if (!width || !height) return undefined
  const scale = Math.min(1, 960 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) return undefined
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  return decode(pixels.data, pixels.width, pixels.height)?.data
}

export function StationQrScanner({ onToken, autoOpen = false }: { onToken: (token: string) => void; autoOpen?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(autoOpen)
  const [message, setMessage] = useState('Point the camera at the station’s current QR code.')

  function close() {
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    setOpen(false)
  }

  useEffect(() => () => streamRef.current?.getTracks().forEach(track => track.stop()), [])

  useEffect(() => {
    if (!open) return
    let stopped = false
    let scanning = false
    let timer: number | undefined
    // Use the same decoder for live frames and uploads on all browsers.
    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not available in this browser.')
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
        if (stopped) { stream.getTracks().forEach(track => track.stop()); return }
        streamRef.current = stream
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        await video.play()
        if (stopped) return
        const scan = async () => {
          if (stopped || scanning || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
          scanning = true
          try {
            const result = await decodeQrImage(video)
            const token = result && extractStationToken(result)
            if (result && !token && !stopped) setMessage('This is not a station QR. Scan the code on the station display.')
            if (token && !stopped) {
              stopped = true
              close()
              onToken(token)
            }
          } catch {
            // A missed frame is normal while the camera focuses.
          } finally {
            scanning = false
          }
        }
        timer = window.setInterval(() => { void scan() }, 350)
      } catch (error) {
        setMessage(error instanceof Error ? `${error.message} Choose a QR image or use the phone camera fallback.` : 'Unable to open the camera.')
      }
    }
    void start()
    return () => {
      stopped = true
      if (timer) window.clearInterval(timer)
      streamRef.current?.getTracks().forEach(track => track.stop())
      streamRef.current = null
    }
  }, [open, onToken])

  async function chooseImage(file: File | undefined) {
    if (!file) return
    try {
      const image = await createImageBitmap(file)
      let rawValue: string | undefined
      try {
        rawValue = await decodeQrImage(image)
      } finally {
        image.close()
      }
      const token = rawValue && extractStationToken(rawValue)
      if (!token) throw new Error('No RailConnect station QR was found in that image.')
      close()
      onToken(token)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'That QR image could not be read.')
    }
  }

  return <>
    <button className="secondary-button booking-method__scan" type="button" onClick={() => { setMessage('Point the camera at the station’s current QR code.'); setOpen(true) }}>
      <Camera size={17} /> Scan station QR
    </button>
    {open && <section className="qr-scanner" aria-live="polite">
      <div className="qr-scanner__header"><strong>Scan station QR</strong><button className="icon-button" type="button" aria-label="Close scanner" onClick={close}><X size={18} /></button></div>
      <video ref={videoRef} className="qr-scanner__video" playsInline muted />
      <p>{message}</p>
      <input ref={inputRef} className="visually-hidden" type="file" accept="image/*" capture="environment" onChange={(event) => { void chooseImage(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
      <button className="secondary-button" type="button" onClick={() => inputRef.current?.click()}><ImageUp size={16} /> Choose QR image</button>
    </section>}
  </>
}
