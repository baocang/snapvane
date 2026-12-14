import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'

export async function toolbar(browser, id, page) {
  const getTargets = async type => (await browser.send('Target.getTargets',{filter:[{type}]})).targetInfos
  const tabs = await getTargets('tab')
  const tab = tabs.find(t => t.url === page.url()) || (tabs.length === 1 && tabs[0])
  assert.ok(tab, 'Target tab not found')
  await browser.send('Extensions.triggerAction',{id,targetId:tab.targetId})
  const url = 'chrome-extension://' + id + '/popup.html'
  let popup
  for (let attempt=0; attempt<80 && !popup; attempt++) {
    await wait(30)
    popup = (await getTargets('page')).find(p=>p.url === url)
  }
  assert.ok(popup,'No action popup')
  const {sessionId} = await browser.send('Target.attachToTarget',{targetId:popup.targetId,flatten:false})
  let n=0
  async function send(method, params={}) {
    const message = {id:++n,method,params}
    return new Promise((resolve,reject) => {
      const timer = setTimeout(()=>{remove(); reject(Error('Timeout '+method))},4000)
      const remove = () => { clearTimeout(timer); browser.off('Target.receivedMessageFromTarget',onResponse) }
      function onResponse(m) {
        if (m.sessionId !== sessionId) return
        const data = JSON.parse(m.message)
        if (data.id !== message.id) return
        remove()
        if (data.error) reject(Error(data.error.message))
        else resolve(data.result)
      }
      browser.on('Target.receivedMessageFromTarget', onResponse)
      browser.send('Target.sendMessageToTarget',{sessionId,message:JSON.stringify(message)}).catch(e=>{remove();reject(e)})
    })
  }
  async function evaluate(expression) {
    const {result,exceptionDetails} = await send('Runtime.evaluate',{expression,returnByValue:true})
    if (exceptionDetails) throw Error(exceptionDetails.exception.description)
    return result.value
  }
  for (let i=0;i<50;i++) {
    if (await evaluate('!!document.querySelector("#shot-full kbd")?.innerHTML')) break
    await wait(20)
  }
  await wait(120)
  return {send,evaluate, click: selector=>evaluate('document.querySelector('+JSON.stringify(selector)+').click()')}
}
