import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile,stat,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const run=promisify(execFile);
const src=fileURLToPath(new URL('../native/',import.meta.url));
let building;
async function compile(dir) {
  if(process.platform!=='darwin')throw Error('The floating window requires macOS');
  const app=join(dir,'History Graph.app'), bin=join(app,'Contents/MacOS'), target=join(bin,'HistoryGraph');
  // The host may refresh its plugin cache while swiftc is running. Build from
  // immutable input bytes and reuse the signed result across timestamp changes.
  const [source,plist]=await Promise.all(['Panel.swift','Info.plist'].map(name=>readFile(join(src,name))));
  const key=createHash('sha256').update(process.arch).update(source).update(plist).digest('hex');
  const marker=join(dir,'panel-build.sha256');
  if(await readFile(marker,'utf8').catch(()=>null)===key && await stat(target).catch(()=>null))return app;
  await mkdir(bin,{recursive:true,mode:0o700});
  const scratch=await mkdtemp(join(dir,'panel-build-'));
  try {
    const input=join(scratch,'Panel.swift');
    const output=join(scratch,'HistoryGraph');
    await writeFile(input,source);
    await run('/usr/bin/swiftc',['-module-cache-path',join(dir,'swift-cache'),input,'-o',output],{timeout:120000});
    await writeFile(join(app,'Contents/Info.plist'),plist);
    await rename(output,target);
    await run('/usr/bin/codesign',['--force','--sign','-',app]);
    await run('/usr/bin/codesign',['--verify','--strict',app]);
    await writeFile(marker,key,{mode:0o600});
  } finally { await rm(scratch,{recursive:true,force:true}); }
  return app;
}
export async function buildPanel(dir) {
  if(!building)building=compile(dir).finally(()=>{building=null});
  return building;
}
export async function presentPanel(dir,{threadId,node,scope}) {
  const app=await buildPanel(dir);
  const stamp=randomUUID(), file=join(dir,'panel.json');
  await writeFile(file+'.'+stamp,JSON.stringify({stamp,thread:threadId,node,scope}),{mode:0o600});
  await rename(file+'.'+stamp,file);
  await run('/usr/bin/open',[app],{timeout:10000});
  return {opened:true};
}
