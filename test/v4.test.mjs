import test from 'node:test';
import assert from 'node:assert/strict';
import {projectMatcher, readProjects} from '../plugins/codex-history-graph/lib/projects.mjs';
import {GraphService} from '../plugins/codex-history-graph/lib/service.mjs';
import {overview, searchCatalog} from '../plugins/codex-history-graph/public/overview.js';

const project=(id,name,...paths)=>({id,name,roots:paths.map(path=>({path}))});
const projects=[
  project('a','Notes','/work/notes'),
  project('b','Notes QA','/work/notes/test/','/other','C:\\Notes\\Test'),
];
test('project assignment wins, legacy sessions use deepest whole root, ambiguous matches fall back',()=>{
  const match=projectMatcher(projects);
  assert.equal(match({projectId:'a',cwd:'/other'}).projectName,'Notes');
  assert.equal(match({cwd:'/work/notes/test'}).projectName,'Notes QA');
  assert.equal(match({cwd:'/work/notes/testing'}).projectName,'Notes');
  assert.equal(match({cwd:'c:/notes/test/sub'}).projectId,'b');
  assert.equal(match({cwd:'/work/notes2'}),undefined);
  assert.equal(projectMatcher([...projects,project('c','Shared','/other')])({cwd:'/other'}),undefined);
  const threads=['/work/notes/test','/other','/home/test','/tmp/test'].map((cwd,i)=>({id:String(i),cwd,...match({cwd})}));
  const groups=overview(threads).nodes.filter(n=>n.project);
  assert.deepEqual(groups.map(n=>[n.label,n.count]),[['Notes QA',2],['home/test',1],['tmp/test',1]]);
});
test('paged projects refresh after a rename, unsupported servers still return directory groups',async()=>{
  let calls=0;
  const rpc={on(){},async request(method,{cursor}){
    calls++;assert.equal(method,'project/list');
    if(cursor)return {data:[projects[1]]};
    return {data:[{...projects[0],name:calls===1?'Old':'New'}],nextCursor:'next'};
  }};
  const service=new GraphService(rpc,{get:()=>({})});
  const page={threads:[{id:'one',cwd:'/work/notes'},{id:'two',cwd:'/other'}]};
  assert.deepEqual((await service.searchable(page)).threads.map(t=>t.projectName),['Old','Notes QA']);
  await service.searchable(page);assert.equal(calls,2);
  assert.equal((await service.searchable(page,true)).threads[0].projectName,'New');
  rpc.request=async()=>{throw Error('unsupported')};
  const legacy=new GraphService(rpc,{get:()=>({})});
  assert.equal(overview((await legacy.searchable(page)).threads).nodes[0].label,'notes');
  await assert.rejects(readProjects({request:async()=>({data:[],nextCursor:'bad'})}),/pagination/);
});
test('title search is scoped to visible sessions, keeps favorites and loaded excerpts, handles edits',async()=>{
  const labels={'one:1':'Design 稿','two:2':'阶段二','other:1':'不要显示'};
  const service=new GraphService({on(){}},{get:()=>labels},{demo:true});
  const page={threads:[{id:'one',name:'自定义会话',cwd:'/work/notes/test',projectName:'Notes QA'},{id:'two',name:'其他'}]};
  const {threads}=await service.searchable(page);
  for(const q of ['自定义','notes QA','/work/notes','ＤＥＳＩＧＮ'])assert.equal(searchCatalog(threads,q)[0].session.id,'one');
  assert.equal(searchCatalog(threads,'不要显示').length,0);
  assert.equal(searchCatalog(threads,'阶段')[0].node.id,'two:2');
  const loaded=[{threadId:'one',id:'one:1',label:labels['one:1'],preview:'摘要',favorite:true}];
  assert.equal(searchCatalog(threads,'design',loaded).length,1);
  assert.equal(searchCatalog(threads,'摘要',loaded)[0].node.id,'one:1');
  assert.equal(searchCatalog(threads,'',loaded).length,3);
  delete labels['one:1'];
  assert.equal(searchCatalog((await service.searchable(page)).threads,'design').length,0);
  assert.equal(page.threads[0].customNodes,undefined);
});
