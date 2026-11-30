import {ExecutionBudgetError} from '../execution-context/analysis-failure';
import {canonicalDecompositions,compatibilityDecompositions,combiningClasses,compositionPairs,
 maximumCanonicalExpansion,maximumCompatibilityExpansion} from './unicode-normalization-data';
export type NormalizationForm = 'NFC'|'NFD'|'NFKC'|'NFKD';
const inputLimit=65536;
function lookup<T>(point:number,rows:ReadonlyArray<[number,T]>):T|undefined {
 let low=0,high=rows.length-1;
 while(low<=high){const mid=(low+high)>>>1,row=rows[mid];if(point<row[0])high=mid-1;else if(point>row[0])low=mid+1;else return row[1];}
 return undefined;
}
function composed(first:number,second:number):number|undefined {
 // Modern Hangul L+V and LV+T, including pairs whose second class is zero.
 if(first>=0x1100&&first<0x1113&&second>=0x1161&&second<0x1176)return 0xac00+(first-0x1100)*588+(second-0x1161)*28;
 if(first>=0xac00&&first<0xd7a4&&(first-0xac00)%28===0&&second>0x11a7&&second<0x11c3)return first+second-0x11a7;
 let low=0,high=compositionPairs.length-1;
 while(low<=high){const mid=(low+high)>>>1,row=compositionPairs[mid],order=first-row[0]||second-row[1];
  if(order<0)high=mid-1;else if(order>0)low=mid+1;else return row[2];}
 return undefined;
}
// Walk the fully decomposed sequence without constructing it. Tables are
// flattened and cycle/expansion checked at generation; Hangul is algorithmic.
function decompose(text:string,compatibility:boolean,visit:(point:number)=>void):void {
 const rows=compatibility?compatibilityDecompositions:canonicalDecompositions;
 for(let index=0;index<text.length;index++){
  let point=text.charCodeAt(index);const second=text.charCodeAt(index+1);
  if(point>=0xd800&&point<=0xdbff&&second>=0xdc00&&second<=0xdfff){point=0x10000+(point-0xd800)*0x400+second-0xdc00;index++;}
  if(point>=0xac00&&point<0xd7a4){const n=point-0xac00;visit(0x1100+Math.floor(n/588));visit(0x1161+Math.floor(n%588/28));if(n%28)visit(0x11a7+n%28);}
  else{const mapped=lookup(point,rows);if(mapped)for(const child of mapped)visit(child);else visit(point);}
 }
}
function canonicalOrder(points:Uint32Array,classes:Uint8Array):void {
 // Stable bottom-up mergesort within nonstarter runs. Two bounded scratch
 // buffers are shared across runs; empty/one-point runs need no sorting work.
 let scratch:Uint32Array|undefined,scratchClasses:Uint8Array|undefined;
 let start=0;
 while(start<points.length){if(classes[start]===0){start++;continue;}let end=start+1;while(end<points.length&&classes[end]!==0)end++;
  if(end-start>1){
   if(!scratch){scratch=new Uint32Array(points.length);scratchClasses=new Uint8Array(points.length);}
   for(let width=1;width<end-start;width*=2){
    for(let left=start;left<end;left+=width*2){const middle=Math.min(left+width,end),right=Math.min(left+width*2,end);let a=left,b=middle;
     for(let out=left;out<right;out++){const source=a<middle&&(b>=right||classes[a]<=classes[b])?a++:b++;
      scratch[out]=points[source];scratchClasses![out]=classes[source];}
    }
    for(let i=start;i<end;i++){points[i]=scratch[i];classes[i]=scratchClasses![i];}
   }
  }start=end;
 }
}
export function unicodeNormalize(text:string,form:NormalizationForm):string {
 if(text.length>inputLimit)throw new ExecutionBudgetError('String.normalize input exceeds 65536 UTF-16 units');
 const compatibility=form==='NFKC'||form==='NFKD';
 const outputLimit=inputLimit*(compatibility?maximumCompatibilityExpansion:maximumCanonicalExpansion);
 let count=0,units=0;
 // Count the entire expanded working sequence before allocating its buffers.
 decompose(text,compatibility,point=>{count++;units+=point>0xffff?2:1;
  if(units>outputLimit)throw new ExecutionBudgetError('String.normalize intermediate exceeds '+outputLimit+' UTF-16 units');});
 const points=new Uint32Array(count),classes=new Uint8Array(count);let cursor=0;
 decompose(text,compatibility,point=>{points[cursor]=point;classes[cursor]=lookup(point,combiningClasses)||0;cursor++;});
 canonicalOrder(points,classes);
 let length=count;
 if(form==='NFC'||form==='NFKC'){
  let out=0,starter=-1,lastClass=0;
  for(let index=0;index<count;index++){
   const point=points[index],ccc=classes[index];
   const composite=starter>=0&&(lastClass===0||lastClass<ccc)?composed(points[starter],point):undefined;
   if(composite!==undefined)points[starter]=composite;
   else{points[out]=point;if(ccc===0)starter=out;out++;lastClass=ccc;}
  }length=out;
 }
 units=0;for(let index=0;index<length;index++){units+=points[index]>0xffff?2:1;
  if(units>outputLimit)throw new ExecutionBudgetError('String.normalize output exceeds '+outputLimit+' UTF-16 units');}
 // No argument spreading and no one-string allocation per scalar. Each chunk
 // holds at most4097 UTF16 units; the final join follows the complete size check.
 const chunks:string[]=[];let chunk='';
 for(let index=0;index<length;index++){const point=points[index];chunk+=point>0xffff
  ?String.fromCharCode(0xd800+Math.floor((point-0x10000)/0x400),0xdc00+(point-0x10000)%0x400):String.fromCharCode(point);
  if(chunk.length>=4096){chunks.push(chunk);chunk='';}}
 if(chunk)chunks.push(chunk);return chunks.join('');
}
