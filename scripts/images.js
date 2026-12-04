import {fail} from '../shared/policy.js';
const MAX_BYTES=8*1024*1024,TTL=10*60*1000;
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
export function pngDimensions(bytes){
 if(bytes.length<33||[137,80,78,71,13,10,26,10].some((b,i)=>bytes[i]!==b)||String.fromCharCode(...bytes.slice(12,16))!=='IHDR')fail('INVALID_IMAGE');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),width=view.getUint32(16),height=view.getUint32(20);
 if(!width||!height||width>8192||height>8192||width*height>16777216)fail('INVALID_IMAGE');
 return{width,height};
}
async function nativeUpload(file,path){
 const picker=globalThis.foundry?.applications?.apps?.FilePicker;
 if(!picker?.upload||!picker?.browse||!picker?.createDirectory)fail('INVALID_DOCUMENT_DATA');
 try{await picker.browse('data',path);}catch{await picker.createDirectory('data',path);}
 const result=await picker.upload('data',path,file,{}, {notify:false});
 if(result?.path!==path+'/'+file.name)fail('OUTCOME_UNKNOWN');
 return result;
}
// One bounded, expiring image per connected world. Staging never writes a file.
export function createImageUploads({worldId,now=Date.now,upload=nativeUpload}){
 let current;
 function get(args){
  if(current&&current.expiresAt<=now())current=null;
  if(!current||current.id!==args.uploadId)fail('NOT_FOUND');
  return current;
 }
 const status=s=>({uploadId:s.id,nextIndex:s.parts.length,receivedBytes:s.received,byteLength:s.byteLength});
 return{
  stage(args){
   if(args.action==='start'){
    if(current&&current.expiresAt<=now())current=null;
    if(current){
     if(current.id!==args.uploadId)fail('RESOURCE_BUSY');
     if(current.sha256!==args.sha256||current.byteLength!==args.byteLength)fail('OPERATION_CONFLICT');
     return status(current);
    }
    if(!Number.isSafeInteger(args.byteLength)||args.byteLength<33||args.byteLength>MAX_BYTES)fail('INVALID_ARGUMENTS');
    current={id:args.uploadId,sha256:args.sha256,byteLength:args.byteLength,parts:[],received:0,expiresAt:now()+TTL};return status(current);
   }
   const s=get(args);
   if(args.action==='status')return status(s);
   if(args.action!=='chunk')fail('INVALID_ARGUMENTS');
   if(args.data.length>32768||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(args.data))fail('INVALID_ARGUMENTS');
   let binary;try{binary=atob(args.data);}catch{fail('INVALID_ARGUMENTS');}
   if(!binary.length||binary.length>24576)fail('INVALID_ARGUMENTS');
   const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
   if(args.index<s.parts.length){const prior=s.parts[args.index];if(!prior||prior.length!==bytes.length||prior.some((b,i)=>b!==bytes[i]))fail('OPERATION_CONFLICT');return status(s);}
   if(args.index!==s.parts.length||s.received+bytes.length>s.byteLength||s.parts.length>=512)fail('INVALID_ARGUMENTS');
   s.parts.push(bytes);s.received+=bytes.length;s.expiresAt=now()+TTL;return status(s);
  },
  async prepare(args){
   const s=get(args);
   if(args.sha256!==s.sha256||s.received!==s.byteLength)fail('INVALID_IMAGE');
   const bytes=new Uint8Array(s.byteLength);let offset=0;for(const part of s.parts){bytes.set(part,offset);offset+=part.length;}
   if(hex(await crypto.subtle.digest('SHA-256',bytes))!==s.sha256)fail('INVALID_IMAGE');
   const dimensions=pngDimensions(bytes);
   if(typeof createImageBitmap==='function'){let image;try{image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));if(image.width!==dimensions.width||image.height!==dimensions.height)fail('INVALID_IMAGE');}catch{fail('INVALID_IMAGE');}finally{image?.close();}}
   const file=new File([bytes],s.id+'.png',{type:'image/png'}),path='worlds/'+worldId+'/hermes-maps';
   return async()=>{
    const result=await upload(file,path);if(result?.path!==path+'/'+file.name)fail('OUTCOME_UNKNOWN');
    if(current===s)current=null;
    return{path:result.path,sha256:s.sha256,byteLength:s.byteLength,...dimensions};
   };
  },
 };
}
