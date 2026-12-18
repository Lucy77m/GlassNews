import {_electron} from '@playwright/test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const dir=mkdtempSync(join(tmpdir(),'gn-crash-'))
writeFileSync(join(dir,'.session-running'),'old')
const app=await _electron.launch({args:['.','--user-data-dir='+dir],env:{...process.env,GLASSNEWS_DISABLE_TRAY:'1'}})
try {
 const page=await app.firstWindow()
 await page.getByText('上次异常退出',{exact:true}).waitFor({timeout:10000})
 await page.getByRole('alert').getByRole('button',{name:'关闭'}).click()
 await page.keyboard.press('Control+,')
 await page.getByRole('tab',{name:'高级与诊断'}).click({timeout:4000})
 const panel=page.getByRole('region',{name:'数据健康与稳定性'})
 await panel.getByText(/DB .*WAL/).waitFor({timeout:5000})
 await panel.getByRole('button',{name:'预览清理'}).click()
 await panel.getByText(/预计可回收/).waitFor({timeout:4000})
 console.log('PASS sentinel and preview')
 await page.keyboard.press('Escape')
 const nav=page.getByRole('navigation')
 await nav.getByRole('button',{name:/关注与收藏/}).first().click({timeout:12000})
 await page.waitForFunction(()=>sessionStorage.getItem('gn-view')==='watchlist',undefined,{timeout:5000})
 for(let i=0;i<3;i++){
 const t=Date.now()
 await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.isVisible()).webContents.forcefullyCrashRenderer())
 await new Promise(r=>setTimeout(r,350))
 const state=await app.evaluate(async({BrowserWindow})=>{
 const wc=BrowserWindow.getAllWindows().find(w=>w.isVisible()).webContents
 for(let k=0;k<80;k++){
 await new Promise(r=>setTimeout(r,75))
 try{
 const result=await wc.executeJavaScript("document.querySelector('nav') && [sessionStorage.getItem('gn-view'),window.glassNewsDesktop.stability.state()]")
 if(result)return result
 }catch{}
 }
 })
 console.log(i,Date.now()-t,state)
 assert.equal(state[0],'watchlist');assert.equal(state[1].safe,i===2);assert.ok(Date.now()-t<=3000)
 }
} finally {await app.close()}

assert.equal(existsSync(join(dir,'.session-running')),false)
