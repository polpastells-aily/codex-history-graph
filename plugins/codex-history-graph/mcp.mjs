import {createInterface} from 'node:readline';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
let startup;
async function launch() {
  const file = fileURLToPath(new URL('./launch.mjs', import.meta.url));
  await promisify(execFile)(process.execPath, [file], { timeout: 15000 });
}
async function handle({method,params}){
  switch(method){
    case 'initialize':
      // Keep the local watcher running when Codex starts the plugin.
      if (process.platform === 'darwin' && !startup) {
        startup = launch().catch(error => {
          console.error('History Graph startup:', error.message);
          startup = null;
        });
      }
      return {protocolVersion:params.protocolVersion,serverInfo:{name:'history-graph',version:'0.5.1'},capabilities:{tools:{},resources:{}}};
    case 'ping':return {};
    case 'tools/list':return {tools:[]};
    case 'resources/list':return {resources:[]};
    case 'resources/templates/list':return {resourceTemplates:[]};
    default:throw Error('Unsupported method');
  }
}
const send=message=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
createInterface({input:process.stdin}).on('line',async line=>{
  let message;
  try{
    message=JSON.parse(line);
    if(message.id===undefined)return;
    send({id:message.id,result:await handle(message)});
  }catch(e){send({id:message?.id??null,error:{code:message?-32601:-32700,message:e.message}})}
});
