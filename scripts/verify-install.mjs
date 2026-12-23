// End-to-end installation from the committed tree, in a disposable user profile.
// No GitHub access: Git rewrites the example owner to a temporary bare repository.
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, readdir, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { dataRoot, version } from '../plugins/codex-history-graph/lib/runtime.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const temp = await realpath(await mkdtemp(join(tmpdir(), 'history-graph-install-')));
const home = join(temp, 'New User');
const codexHome = join(home,'.codex');
const repo = join(temp,'origin','codex-history-graph.git');
const env = {
  HOME: home, CODEX_HOME: codexHome, PATH: process.env.PATH, LANG: 'en_US.UTF-8',
  GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:join(home,'.gitconfig'),
  GIT_ALLOW_PROTOCOL:'file', GIT_TERMINAL_PROMPT:'0',
  TMPDIR:temp
};
const data = dataRoot(env,home);
const selector='codex-history-graph@history-graph';
const run=async (exe,args,extra={})=>(await promisify(execFile)(exe,args,{
  cwd:temp,env,timeout:60000,maxBuffer:2**20,...extra
})).stdout.trim();
const cli=(...args)=>run('codex',['plugin',...args,'--json']).then(JSON.parse);
const step=s=>console.log('✓ '+s);
let launch,child;
async function testMCP(installed){
  child=spawn(process.execPath,[join(installed,'mcp.mjs')],{cwd:temp,env,stdio:['pipe','pipe','inherit']});
  const lines=createInterface({input:child.stdout});
  let id=0;
  async function call(method,params={}){
    const reply=once(lines,'line',{signal:AbortSignal.timeout(25000)});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
    const response=JSON.parse((await reply)[0]);
    assert.equal(response.id,id);
    assert.ok(!response.error && !response.result.isError,'Request failed: '+method);
    return response.result;
  }
  assert.equal((await call('initialize',{protocolVersion:'2025-11-25'})).serverInfo.version,version);
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  assert.deepEqual(await call('tools/list'), {tools:[]});
  assert.deepEqual(await call('resources/list'), {resources:[]});
  child.stdin.end();
  step('Installed MCP startup exposes no docked graph');
}
try {
  await mkdir(codexHome,{recursive:true});
  await mkdir(dirname(repo));
  await run('git',['clone','--bare','--no-local',root,repo]);
  // A local tag in the throwaway mirror also supports pre-release verification.
  await run('git',['--git-dir',repo,'tag','-f','v'+version,'HEAD']);
  const mirror=pathToFileURL(dirname(repo)).href+'/';
  await writeFile(env.GIT_CONFIG_GLOBAL,'[url "'+mirror+'"]\n    insteadOf = https://github.com/graph-fixture/\n');
  await run('git',['clone','--depth','1','--branch','v'+version,'https://github.com/graph-fixture/codex-history-graph.git','download']);
  const download=join(temp,'download');
  await run(process.execPath,['--test'],{cwd:download});
  step('Fresh Git checkout including tests, no package installation');
  if(process.argv.includes('--local')){
    await cli('marketplace','add',download);
    step('Local marketplace from fresh checkout');
  }else{
    await cli('marketplace','add','graph-fixture/codex-history-graph','--ref','v'+version);
    step('Git marketplace and ref via local Git mirror');
  }
  const result=await cli('add',selector);
  assert.equal(result.version,version);
  const installed=await realpath(result.installedPath);
  assert.ok(installed.startsWith(codexHome+sep));
  const installedList=await cli('list','--marketplace','history-graph');
  assert.ok(installedList.installed.some(p=>p.pluginId===selector && p.enabled));
  assert.ok(!(await readdir(installed)).includes('source-location.json'));
  await rename(download,join(temp,'moved-source'));
  step('Installed and enabled v'+version+' in a clean CODEX_HOME, downloaded tree moved');
  launch=(...args)=>run(process.execPath,[join(installed,'launch.mjs'),...args]);
  const urls=await Promise.all([launch('--demo'),launch('--demo')]);
  assert.ok(urls[0]===urls[1],'Parallel launch did not reuse listener');
  const url=new URL(urls[0]);
  assert.equal(url.hostname,'127.0.0.1');
  const headers={'X-Graph-Token':url.hash.slice(1),'Content-Type':'application/json'};
  async function request(path,payload) {
    const response=await fetch(new URL('/api/'+path,url),{
      headers, method:payload?'POST':'GET',body:payload?JSON.stringify(payload):undefined,
      redirect:'error',signal:AbortSignal.timeout(5000)
    });
    assert.equal(response.status,200,path);return response.json();
  }
  const html=await (await fetch(url.origin)).text();
  assert.ok(html.includes('/app.js'));
  for(const asset of ['app.js','layout.js','overview.js','pins.js','style.css'])assert.equal((await fetch(new URL(asset,url))).status,200);
  assert.equal((await request('catalog')).threads.length,2);
  assert.equal((await request('graph?threadId=demo-main')).nodes.length,5);
  const fork=await request('fork',{threadId:'demo-main',turnId:'turn-2',requestId:'install-check'});
  assert.equal(fork.verified,true);
  const family=await request('graph?threadId='+fork.threadId);
  assert.equal(family.threadTips[fork.threadId],'demo-main:turn-2');
  assert.equal(family.threads.length,3);
  assert.equal(family.nodes.filter(n=>n.pending).length,1);
  await request('label',{id:'demo-main:turn-1',label:'Sample'});
  await request('pin',{op:'add',id:'demo-main:turn-1'});
  await launch('--demo','--stop');
  const restart=new URL(await launch('--demo'));
  const graph=await (await fetch(new URL('/api/graph?threadId=demo-main',restart),{headers:{'X-Graph-Token':restart.hash.slice(1)}})).json();
  assert.equal(graph.nodes[0].label,'Sample');
  const {pins}=await (await fetch(new URL('/api/catalog',restart),{headers:{'X-Graph-Token':restart.hash.slice(1)}})).json();
  assert.equal(pins.items[0].label,'Sample');
  assert.equal(graph.nodes[0].favorite,false);
  assert.ok(!(await readdir(installed)).includes('.data'));
  await readFile(join(data,'demo.sqlite'));
  step('Browser assets, concurrent launch, sample fork, restart and persisted independent pins and labels');
  await testMCP(installed);
  if(process.platform==='darwin' && process.argv.includes('--swift')){
    const panel=pathToFileURL(join(installed,'lib/panel.mjs')).href;
    const app=await run(process.execPath,['--input-type=module','-e',
      'import {buildPanel} from '+JSON.stringify(panel)+';console.log(await buildPanel(process.argv[1]))',data],{timeout:180000});
    await run('/usr/bin/codesign',['--verify','--strict',app]);
    step('Compiled and verified macOS helper from installed files');
  }
  await launch('--stop');await launch('--demo','--stop');
  await cli('remove',selector);
  launch=undefined;
  await cli('marketplace','remove','history-graph');
  await readFile(join(data,'demo.sqlite'));
  step('Stopped both listeners, uninstalled plugin and removed marketplace; user state kept');
} finally {
  child?.kill();
  if(launch)await Promise.allSettled([launch('--stop'),launch('--demo','--stop')]);
  await rm(temp,{recursive:true,force:true});
}
