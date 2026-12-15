import { useEffect, useRef, useState } from 'react'
import { Camera, ImageUp, X } from 'lucide-react'

type DetectorResult = { rawValue?: string }
type Detector = { detect(source: ImageBitmapSource): Promise<DetectorResult[]> }
type DetectorConstructor = new (options?: { formats?: string[] }) => Detector

function getDetector() {
  return (window as Window & { BarcodeDetector?: DetectorConstructor }).BarcodeDetector
}

function extractStationToken(value: string) {
  try {
    const url = new URL(value, window.location.origin)
    return url.searchParams.get('token')
  } catch {
    return /^[A-Za-z0-9_-]{20,}$/.test(value) ? value : null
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
    const DetectorClass = getDetector()
    const detector = DetectorClass ? new DetectorClass({ formats: ['qr_code'] }) : undefined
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
        const scan = async () => {
          if (stopped || scanning || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
          scanning = true
          try {
            const result = detector ? (await detector.detect(video))[0]?.rawValue : await decodeQrImage(video)
            const token = result && extractStationToken(result)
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
    const DetectorClass = getDetector()
    try {
      const image = await createImageBitmap(file)
      let rawValue: string | undefined
      try {
        rawValue = DetectorClass
          ? (await new DetectorClass({ formats: ['qr_code'] }).detect(image))[0]?.rawValue
          : await decodeQrImage(image)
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
