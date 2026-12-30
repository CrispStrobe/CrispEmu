// SPDX-License-Identifier: MPL-2.0
// Optional DOM integration probe. Pass an extracted portable directory.
// Supply jsdom externally. No browser startup, network, or npm install.
import {intelHex} from '../intel-hex.js'
import {c3App, c3Flash, testRom} from './esp-app-fixture.mjs'
import {createRequire} from 'node:module'
import {resolve, join} from 'node:path'
import {pathToFileURL} from 'node:url'
const root=resolve(process.argv[2] || '.')
const file=name=>join(root,name)
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {JSDOM}=createRequire(import.meta.url)(process.env.JSDOM_PATH || 'jsdom')
const dom=new JSDOM(readFileSync(file('lab.html'),'utf8'), {url:'http://127.0.0.1:8000/lab.html'})
const {window}=dom
Object.assign(globalThis,{window,document:window.document,Option:window.Option,location:window.location})
let renders=0
globalThis.ImageData=class {constructor(data,w,h){ assert.equal(data.length,w*h*4);this.data=data }}
window.HTMLCanvasElement.prototype.getContext=()=>({putImageData(img){ assert.ok(img.data.some(v=>v));renders++ }})
let done, latestWorker
globalThis.Worker=class {
 constructor(url) {
  latestWorker=this
  this.self={postMessage:data=>this.onmessage({data})}
  globalThis.self=this.self
  this.ready=import(url+'?'+Math.random())
 }
 postMessage(data){ done=this.ready.then(()=>this.self.onmessage({data})) }
 terminate(){}
}
await import(pathToFileURL(file('lab-view.js')))
const $=id=>document.getElementById(id)
async function click(id){ $(id).click();await done; assert.equal($('error').textContent,'') }
for (const o of Array.from($('cpu').options)) {
 $('cpu').value=o.value; $('cpu').onchange()
 await click('step');assert.match($('status').value,/1 step/)
 await click('run')
 assert.ok($('events').textContent.includes(o.value==='cardiac'?'CARD  42':['tms1600','microtronic'].includes(o.value)?'$0A':'$2A'),o.value)
 await click('reset')
 assert.match($('status').value,/0 steps/)
 if(['cardiac','microtronic'].includes(o.value)){
  const card=o.value==='cardiac'
  $('bytes').value=card?'004\n504\n900':'FF0 FE0 F00'
  $('bytes').oninput();await click('run')
  assert.equal($('reply').hidden,false)
  $('answer').value=card?'-21':'B'
  $('reply').dispatchEvent(new window.Event('submit',{cancelable:true}))
  await done
  assert.ok($('events').textContent.includes(card?'CARD  -21':'OUT  $0B'))
 }
 if(['i80386dx','harris286'].includes(o.value)){
  assert.equal($('wiring').hidden,false)
  $('phase').checked=true; $('phase').oninput()
  $('hold').value='12'; $('hold').oninput()
  await click('step');assert.match($('status').value,/0 retired/)
  await click('run');assert.match($('bus').textContent,/memory-read/);assert.match($('bus').textContent,/waits/)
  $('disconnect').checked=true; $('disconnect').oninput()
  $('run').click();await done; assert.match($('error').textContent,/FLOATING/)
 }
 if(o.value==='m68000'){
 $('bytes').value='00 20 00 00 00 00 00 08 10 39 00 F0 00 02 13 C0 00 F0 00 02 60 F2'; $('bytes').oninput()
 await click('reset')
 $('limit').value='3'
 for(const byte of ['41','42']){
 $('answer').value=byte;$('reply').dispatchEvent(new window.Event('submit',{cancelable:true}));await done
 assert.ok($('events').textContent.includes('UART  $'+byte))
 }
 $('limit').value='100'
 }
 if(o.value==='m6809'){
   $('bytes').value='B6 A0 01 B7 A0 01 20 F8';$('bytes').oninput()
   await click('reset')
   $('answer').value='41';$('reply').dispatchEvent(new window.Event('submit',{cancelable:true}));await done
   assert.match($('events').textContent,/ACIA  \$41/)
 }
 if(o.value==='i8085'){
  $('breakpoint').value='2';$('history').checked=true;$('memory').value='0'
  await click('run')
  assert.match($('status').value,/breakpoint/)
  await click('inspect');assert.match($('inspection').textContent,/memory/)
  await click('run'); assert.match($('status').value,/halted/)
 }
 if(o.value==='cpm64k' && process.env.CPM_SYSTEM){
  const img=readFileSync(process.env.CPM_SYSTEM)
  await $('system').onchange({target:{files:[{size:img.length,arrayBuffer:async()=>img}]}})
  await click('prompt-run')
  assert.match($('panel').value,/A>$/)
  $('answer').value='DIR';$('reply').dispatchEvent(new window.Event('submit',{cancelable:true}));await done
  assert.match($('panel').value,/LAB +COM/)
  const drive=$('disk')
  await drive.onchange({target:{files:[{size:7}]}})
  assert.match($('error').textContent,/drive image/)
  assert.match($('panel').value,/LAB +COM/)
  $('answer').value='REN NEW.COM=LAB.COM'
  $('reply').dispatchEvent(new window.Event('submit',{cancelable:true}))
  await done
  let saved
  window.HTMLAnchorElement.prototype.click=function(){saved=this.href}
  await click('save-disk')
  const disk=await (await fetch(saved)).arrayBuffer()
  await drive.onchange({target:{files:[{size:disk.byteLength, arrayBuffer:async()=>disk}]}})
  assert.equal($('bytes').disabled,true)
  await click('prompt-run')
  $('answer').value='NEW'
  $('reply').dispatchEvent(new window.Event('submit',{cancelable:true}))
  await done
  assert.ok($('panel').value.includes('NEW\n*\nA>'))
 }
 if(o.value==='esp32'){
  $('bytes').value='06 01 00 00 00 00 F4 3F 21 FF FF 32 22 00 32 62 00 06 FF FF'
  $('bytes').oninput();await click('reset')
  $('answer').value='A5';$('reply').dispatchEvent(new window.Event('submit',{cancelable:true}));await done
  assert.ok($('events').textContent.includes('UART0  $A5'))
 }
 if(o.value==='esp32c3' || o.value==='pdp11'){
  const pdp=o.value==='pdp11'
  const data=pdp?new Uint8Array(10485760):c3App()
  if(pdp) data.set([42,0])
  const original=$('bytes').value
  const mount=async (image,id='extra-file')=>$(id).onchange({target:{files:[{
    name:'example',size:image.byteLength,arrayBuffer:async()=>image.buffer
  }]}})
  await mount(data)
  assert.equal($('file').disabled,!pdp)
  await click('run')
  assert.match($('events').textContent,pdp?/RAM 0500  \$2A/:/UART0  \$A5/)
  if(!pdp) assert.match($('status').value,/esp-app/)
  const state=$('status').value
  await mount(new Uint8Array(0))
  assert.ok($('error').textContent)
  assert.equal($('status').value,state)
  if(pdp){
   data.set([0xc0,0x15,0x34,0x12,0x1f,0x10,0x40,1,0,0])
   await mount(data)
   $('boot').checked=true
   $('boot').onchange()
   assert.equal($('file').disabled,true)
   $('memory').value='0'
   await click('run')
   assert.match($('status').value,/Boot · RL0/)
   assert.match($('events').textContent,/RAM 0500  \$1234/)
   assert.match($('inspection').textContent,/file .*C0 15 34 12/)
   if(process.env.V7_IMAGE){
    await mount(Uint8Array.from(readFileSync(process.env.V7_IMAGE)))
    $('v7-mode').checked=true
    $('v7-mode').onchange()
    assert.equal($('step-controls').hidden,true)
    assert.equal($('v7-command').disabled,true)
    await click('v7-start')
    assert.match($('v7-output').textContent,/mem = [0-9]+/)
    assert.equal($('v7-command').disabled,false)
    const send=async line=>{
     $('v7-command').value=line
     $('v7-form').dispatchEvent(new window.Event('submit',{cancelable:true}))
     await done
    }
    await send('cd /bin; ls /rl2unix')
    assert.match($('v7-output').textContent,/\n\/rl2unix\n# $/)
    await send('nosuchcommand')
    assert.match($('status').value,/^Exit 1/)
    await send('pwd')
    assert.match($('v7-output').textContent,/\n\/bin\n# $/)
    await send('echo CRISPEMU-SAVED > /proof')
    let saved
    const clickAnchor=window.HTMLAnchorElement.prototype.click
    window.HTMLAnchorElement.prototype.click=function(){saved=this.href}
    try {
     await click('v7-save')
    } finally { window.HTMLAnchorElement.prototype.click=clickAnchor }
    assert.equal($('status').value,'RL02 disk image exported')
    const exported=new Uint8Array(await (await fetch(saved)).arrayBuffer())
    assert.equal(exported.length,10485760)
    await send(' ')
    assert.match($('error').textContent,/printable ASCII/)
    const stale=latestWorker
    $('v7-stop').click()
    assert.equal($('v7-command').disabled,true)
    stale.onmessage({data:{v7:{output:'STALE',elapsedMs:1}}})
    assert.doesNotMatch($('v7-output').textContent,/STALE/)
    await click('v7-start')
    await send('pwd')
    assert.match($('v7-output').textContent,/\n\/\n# $/)
    await send('ls /proof')
    assert.match($('v7-output').textContent,/\n\/proof not found\n# $/)
    await mount(exported)
    $('v7-mode').checked=true
    $('v7-mode').onchange()
    await click('v7-start')
    await send('cat /proof')
    assert.match($('v7-output').textContent,/\nCRISPEMU-SAVED\n# $/)
   }
  } else {
   await mount(c3Flash(),'flash')
   assert.equal($('rom-label').hidden,false)
   await click('run')
   assert.match($('status').value,/esp-flash · app/)
   assert.match($('events').textContent,/UART0  \$A5/)
   await mount(testRom('esp32c3',0x40000000,243),'rom')
   await click('run')
   assert.match($('status').value,/esp-flash · rom/)
   assert.match($('events').textContent,/UART0  \$2A/)
  }
  $('eject').click()
  assert.equal($('boot-label').hidden,true)
  assert.equal($('rom-label').hidden,true)
  assert.equal($('file').disabled,false)
  assert.equal($('bytes').value,original)
 }
 if(o.value==='atmega328p'){
  const program=Uint8Array.of(15,239,4,185,9,226,5,185,255,207)
  const open=source=>$('ihex').onchange({target:{files:[{
   size:source.length,arrayBuffer:async()=>new TextEncoder().encode(source).buffer
  }]}})
  await open(intelHex(program))
  await click('run')
  assert.match($('events').textContent,/PORTB  \$29/)
  const state=$('status').value
  await open(':0000000100')
  assert.match($('error').textContent,/checksum/)
  assert.equal($('status').value,state)
  assert.match($('bytes').value,/09 E2/)
 }
 console.log(o.value)
}
assert.ok(renders>=6);dom.window.close()
