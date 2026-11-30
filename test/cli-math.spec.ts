import {spawnSync} from 'child_process';
import {mkdtempSync,writeFileSync} from 'fs';
import {tmpdir} from 'os';
import {join,resolve} from 'path';
import {removeSync} from 'fs-extra';
import {runFile} from '../src/cli/runtime';
import {hasExecutionBoundary,isForkedCompletion} from '../src';
import {getProperties} from '../src/execution-context/Heap';
import {isThrownValue} from '../src/types';
import {effectPaths} from '../src/effects';
import {Math as ESMath} from '../src/math/Math';
import {assertPinnedNode} from './commonjs/oracle';

beforeAll(assertPinnedNode);
let directory:string;
beforeEach(()=>{directory=mkdtempSync(join(tmpdir(),'prophet-cli-math-'));});
afterEach(()=>removeSync(directory));
function run(source:string,name='entry.cjs'){writeFileSync(join(directory,name),source);return runFile({script:name,args:[],runtime:'node@24.21.0',maxSteps:100000,maxEvents:0},directory);}
function normal(source:string,name='entry.cjs'){const result=run(source,name);expect(result.status).toBe('evaluated');expect(result.completion).toBeDefined();expect(hasExecutionBoundary(result.completion!)).toBe(false);expect(isForkedCompletion(result.completion!)).toBe(false);expect(isThrownValue(result.completion!)).toBe(false);return result;}
test('automatic CLI exposes shared round with signed zero, live coercion, aliases and new errors',()=>{
 const result=normal(`let calls=0,caught=0;const input={valueOf:function(){calls++;return '-2.5';}};const round=Math.round;const random=Math.random;try{new round(input);}catch(e){if(e instanceof TypeError)caught++;}try{new random(input);}catch(e){if(e instanceof TypeError)caught++;}module.exports=round===Math.round&&random===Math.random&&round.call({},input)===-2&&calls===1&&caught===2&&1/round(-0.5)===-Infinity&&Math.floor(1.9)===1;`);
 expect(result.completion).toMatchObject({value:true});expect(getProperties(result.initial.value.global,result.initial).Math).toBe(ESMath);
});
test('automatic CLI round on open randomness stops after conversion effects without running catch or finally',()=>{
 const result=run(`console.log('before');const input={valueOf:function(){console.log('converted');return Math.random();}};try{Math.round(input);}catch(e){console.log('caught');}finally{console.log('finally');}console.log('after');`);
 expect(result.status).toBe('analysis-stop');expect(result.completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
 const paths=effectPaths(result.current.value.effects);expect(paths).toHaveLength(1);expect(paths[0].events.filter(event=>event.kind==='return'&&event.call.operation==='console.stdout.write').map(event=>event.call.args[0])).toMatchObject([{value:'before\n'},{value:'converted\n'}]);
});
test('separate automatic runs isolate shared Math heap writes and retain their initial methods',()=>{
 const first=normal(`Math.round=function(){return 7;};module.exports=Math.round(2.5)===7;`,'first.cjs');expect(first.completion).toMatchObject({value:true});
 expect(getProperties(ESMath,first.initial).round).toBe(ESMath.properties.round);expect(getProperties(ESMath,first.current).round).not.toBe(ESMath.properties.round);
 const second=normal(`module.exports=Math.round(2.5)===3&&Math.floor(2.5)===2;`,'second.cjs');expect(second.completion).toMatchObject({value:true});expect(getProperties(ESMath,second.current).round).toBe(ESMath.properties.round);
});
test('CLI stdout remains the raw generic graph for a concrete round result',()=>{
 writeFileSync(join(directory,'graph.cjs'),'module.exports = Math.round(-0.5);');
 const child=spawnSync(process.env.PROPHET_NODE_BINARY||process.execPath,[resolve('bin/prophet.js'),'--','graph.cjs'],{cwd:directory,encoding:'utf8',timeout:30000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 expect(child.error).toBeUndefined();expect(child.status).toBe(0);expect(child.stderr).toBe('');const graph=JSON.parse(child.stdout);expect(Object.keys(graph).sort()).toEqual(['nodes','roots']);
 const value=graph.nodes.find((node:any)=>node.id===graph.roots.completion.ref);expect(value.entries).toContainEqual(['type','number']);expect(value.entries).toContainEqual(['value',{primitive:'-0'}]);
},40000);
