import {parse,transfers} from './core'

self.onmessage=async (event:MessageEvent<Blob>)=>{
  try {
    const result=parse(await event.data.text())
    self.postMessage({ok:true,result},{transfer:transfers(result)})
  } catch(error) {
    self.postMessage({ok:false,error:error instanceof Error?error.message:'无法读取日志'})
  }
}
