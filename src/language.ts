import hi from './hi.json'
import kn from './kn.json'
import { parcelHi, parcelKn } from './parcelTranslations'

export type Language = 'en' | 'hi' | 'kn'
const dictionaries: Record<string, Record<string, string>> = { hi: { ...hi, ...parcelHi }, kn: { ...kn, ...parcelKn } }
const key = 'railconnect.language'
const attributes = ['aria-label', 'placeholder', 'alt', 'title']
const originals = new WeakMap<Node, Map<string, { source: string; result: string }>>()
let language: Language = 'en'
export function currentLanguage(): Language { return language }
export function subscribeLanguage(listener: () => void) {
  window.addEventListener('railconnect-language', listener)
  return () => window.removeEventListener('railconnect-language', listener)
}

const phrases = Object.keys(hi).filter(k => k.length >= 3 || k === 'm' || k === 'km' || k === 'TO')
  .sort((a,b) => b.length - a.length)
const pattern = new RegExp('(?<![A-Za-z0-9_-])(' + phrases.map(s => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|') + ')(?![A-Za-z0-9_-])', 'g')

function translate(text: string) {
  if (language === 'en' || !/[a-zA-Z]/.test(text)) return text
  const dict = dictionaries[language]
  const value = text.trim().replace(/\s+/g, ' ')
  const warning = value.match(/^You may be within 200 m of (.+)\. Scan the station QR to book\.$/)
  if (warning) {
    const station = dict[warning[1]] || warning[1]
    return (language === 'kn' ? station + ' ನಿಲ್ದಾಣವು 200 ಮೀ ವ್ಯಾಪ್ತಿಯಲ್ಲಿರಬಹುದು. ' : 'आप ' + station + ' से 200 मीटर के भीतर हो सकते हैं। ') + dict['Scan the station QR to book.']
  }
  if (Object.hasOwn(dict,value)) return text.replace(text.trim(), () => dict[value])
  return text.replace(pattern, match => dict[match] ?? match)
}

function render(node: Node, field: string, value: string) {
  let entries = originals.get(node)
  if (!entries) { entries = new Map(); originals.set(node, entries) }
  const previous = entries.get(field)
  const source = previous?.result === value ? previous.source : value
  const result = translate(source)
  entries.set(field, { source, result })
  if (result === value) return
  if (field) (node as Element).setAttribute(field, result)
  else node.nodeValue = result
}

function localize(node: Node) {
  if (node instanceof Element) {
    if (node.matches('script,style,textarea,[translate=no]')) return
    for (const name of attributes) {
      const value = node.getAttribute(name)
      if (value) render(node, name, value)
    }
    for (const child of node.childNodes) localize(child)
  } else if (node instanceof Text && node.data.trim()) render(node, '', node.data)
}

export function setLanguage(next: Language) {
  language = next
  localStorage.setItem(key, next)
  document.documentElement.lang = next
  document.title = translate('RailConnect — Unreserved train tickets')
  localize(document.body)
  window.dispatchEvent(new Event('railconnect-language'))
}

export function initializeLanguage() {
  const saved = localStorage.getItem(key)
  setLanguage(saved === 'hi' || saved === 'kn' ? saved : 'en')
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.target instanceof Element && record.target.closest('[translate=no]')) continue
      if (record.type === 'childList') record.addedNodes.forEach(localize)
      else localize(record.target)
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributeFilter: attributes })
}

export function localizedSvg(svg: string) {
  if (language === 'en') return svg
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  localize(doc.documentElement)
  return new XMLSerializer().serializeToString(doc)
}
