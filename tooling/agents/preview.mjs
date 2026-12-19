// One-off performance target. Serve only build assets on a random loopback port.
import { createServer } from 'node:http'
import { readFileSync, lstatSync } from 'node:fs'
import { extname, join } from 'node:path'
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.woff2':'font/woff2','.svg':'image/svg+xml'}
const server=createServer((req,res)=>{
  const path=req.url==='/'?'index.html':req.url.slice(1)
  try {
    if (!/^(index\.html|favicon\.svg|assets\/[\w.-]+)$/.test(path) || !types[extname(path)]) throw Error()
    const target=join('dist-mobile',path)
    if(!lstatSync(target).isFile()) throw Error()
    const data=readFileSync(target)
    res.writeHead(200,{'Content-Type':types[extname(path)],'Content-Security-Policy':"default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'none'"})
    res.end(data)
  }catch{res.writeHead(404);res.end()}
})
server.listen(0,'127.0.0.1',()=>console.log(server.address().port))
setTimeout(()=>server.close(),60000)
