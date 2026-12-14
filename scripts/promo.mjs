#!/usr/bin/env node
import sharp from 'sharp'
import {readFile, mkdir} from 'node:fs/promises'
const brand=(await readFile('src/icons/mark.svg','utf8')).split(/<svg[^>]*>/)[1].split('</svg>')[0]
await mkdir('store/promo',{recursive:true})
for(const [name,w,h] of [['small',440,280],['marquee',1400,560]]) {
  const width=w/h*280
  const svg=`<svg width="${w}" height="${h}" viewBox="${-width/2} -140 ${width} 280" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="dusk" x1=".3" y1="0" x2=".7" y2="1"><stop stop-color="#1844d2"/><stop offset=".55" stop-color="#407efa"/><stop offset="1" stop-color="#8edfff"/></linearGradient>
    <linearGradient id="sun" x2="0" y2="1"><stop stop-color="#ffe1a0"/><stop offset="1" stop-color="#ff9963"/></linearGradient>
    <clipPath id="screen"><rect x="-110" y="-72" width="220" height="144" rx="9"/></clipPath>
  </defs>
  <rect x="-350" y="-140" width="700" height="280" fill="url(#dusk)"/>
  <g fill="none" stroke="#d9f6ff" opacity=".18">${Array.from({length:9},(_,i)=>'<ellipse rx="'+(195+i*22)+'" ry="'+(110+i*18)+'" transform="rotate(-23)"/>').join('')}</g>
  <g transform="rotate(-10) translate(-18 -5)">
    <rect x="-113" y="-78" width="226" height="156" rx="13" fill="#1439b1" opacity=".65"/>
    <rect x="-119" y="-87" width="238" height="166" rx="13" fill="#b3e2ff"/>
  </g>
  <rect x="-117" y="-67" width="236" height="156" rx="16" fill="#133aca" opacity=".4"/>
  <rect x="-119" y="-81" width="238" height="162" rx="16" fill="#fff"/>
  <g clip-path="url(#screen)">
    <rect x="-110" y="-75" width="220" height="150" fill="#bae9ff"/>
    <circle cx="50" cy="-16" r="29" fill="url(#sun)"/>
    <path d="M-120 30-64-28-7 20 16 5 40 30 109-8 127 76H-121" fill="#71adff"/>
    <path d="M-120 51-39-6 14 37 75 12 126 53V88H-120" fill="#406de4"/>
    <path d="M-130 20-31 49 7 43 61 56 129 12V90H-130" fill="#1641bd"/>
    <path d="M-95-36v-17h17M78-53h17v17M-95 36v17h17M78 53h17V36" fill="none" stroke="white" stroke-width="3.5" stroke-linecap="round"/>
  </g>
  <g transform="translate(-155 17) rotate(-8 38 38) scale(.8)">
    <rect x="-5" y="-5" width="106" height="106" rx="30" fill="white"/>${brand}
  </g>
  <g transform="translate(98 -74)">
    <rect x="-35" y="-17" width="78" height="36" rx="18" fill="#1034aa" opacity=".22"/>
    <rect x="-35" y="-20" width="78" height="36" rx="18" fill="white"/>
    <circle cx="-16" cy="-2" r="9" fill="#f33b59"/>
    <path d="M1-6v8m6-12V6m6-11v6m6-14V9m6-16V3m6-8v6" stroke="#304bda" stroke-width="3" stroke-linecap="round"/>
  </g>
  <path d="M59 34l20 55 10-21 23-9Z" fill="#12295a" stroke="white" stroke-width="4" stroke-linejoin="round"/>
  </svg>`
  const file='store/promo/'+name+'.png'
  const meta=await sharp(Buffer.from(svg),{density:288}).resize(w,h).removeAlpha().png().toFile(file)
  console.log(file,meta.width,meta.height)
}
