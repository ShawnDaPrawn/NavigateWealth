const fs=require('fs');const path=require('path');
let sharp; try { sharp=require('sharp'); } catch { sharp=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-1169-0_26.1130.1169.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/sharp'); }
const base=path.resolve(__dirname,'..');
const jobs=JSON.parse(fs.readFileSync(path.join(base,'source',process.argv[2]||'render-jobs.json'),'utf8'));
async function main(){
let i=0;
for (const job of jobs) {
fs.mkdirSync(path.dirname(job.output),{recursive:true});
const sourceMeta=await sharp(job.input,{density:144,limitInputPixels:100000000}).metadata();
const targetHeight=job.height||Math.round(job.width*sourceMeta.height/sourceMeta.width);
await sharp(job.input,{density:144,limitInputPixels:100000000}).resize({width:job.width,height:targetHeight,fit:'fill'}).png({compressionLevel:9,palette:false}).toFile(job.output);
if (++i%20===0)process.stdout.write('Rendered '+i+'/'+jobs.length+'\n');
}
const specs=JSON.parse(fs.readFileSync(path.join(base,'source/asset-specifications.json'),'utf8'));
const checks=[];
for(const s of specs){const file=path.join(base,s.file);const meta=await sharp(file).metadata(); const bytes=fs.statSync(file).size; if(meta.width!==s.width||meta.height!==s.height)throw Error('Size mismatch '+s.file); if(s.max_bytes&&bytes>s.max_bytes)throw Error('Oversize '+s.file); checks.push({...s,bytes,format:meta.format});}
const files=fs.readdirSync(path.join(base,'01-vector-masters'),{recursive:true}).filter(x=>x.endsWith('.svg'));
for (const file of files){const s=fs.readFileSync(path.join(base,'01-vector-masters',file),'utf8');if(s.includes('<text')||s.includes('<image')||/href=/.test(s))throw Error('Non-outlined master: '+file);}
fs.writeFileSync(path.join(base,'source/validation.json'),JSON.stringify({checked:new Date().toISOString(),masterCount:files.length,allMastersOutlined:true,social:checks},null,2));
console.log(JSON.stringify({rendered:jobs.length,socialChecked:checks.length,masterCount:files.length,maxSocialBytes:Math.max(...checks.map(x=>x.bytes))}));
}
main().catch(e=>{console.error(e);process.exit(1)});

