import {Any, FunctionImplementation, isESNull, isUndefined, ThrownValue, Undefined} from '../types';
import {ESString, TESString} from './String';
import {bindNormal} from '../evaluate';
import {isObjectValue, toString, withValue} from '../conversion/toString';
import {readWellKnownSymbol, toPrimitiveSymbol} from '../Object/wellKnownSymbols';
import {createError} from '../error/Error';
import {BranchResult} from '../execution-context/branches';
import {TExecutionContext} from '../execution-context/ExecutionContext';
import {UnsupportedAnalysisError} from '../execution-context/analysis-failure';
import {NormalizationForm, unicodeNormalize} from './unicode-normalization';

// Keep conversion support honest for both operands: ordinary object methods
// execute through the VM; exotic arrays/functions and symbol hooks stay guarded.
function convert(value:Any,context:TExecutionContext,role:'receiver'|'form'):BranchResult {
 const kind=(value as {type:string}).type;
 if(kind==='array'||kind==='function')throw new UnsupportedAnalysisError('String.normalize array/function '+role+' conversion is not yet supported');
 if(!isObjectValue(value))return toString(value,context);
 return bindNormal(readWellKnownSymbol(value,toPrimitiveSymbol,context),(method,after)=>withValue(method,after,(hook,final)=>{
  if(!isUndefined(hook)&&!isESNull(hook))throw new UnsupportedAnalysisError('String.normalize custom Symbol.toPrimitive '+role+' conversion is not yet supported');
  return toString(value,final);
 }));
}
export const stringNormalize:FunctionImplementation=function*(self,args,context){
 return withValue(self,context,(receiver,branch)=>{
  if(isESNull(receiver)||isUndefined(receiver))return [ThrownValue(createError('TypeError',ESString('String.prototype.normalize called on null or undefined'))),branch];
  return bindNormal(convert(receiver,branch,'receiver'),(string,afterString)=>withValue(string,afterString,(value,after)=>
   withValue(args.length?args[0]:Undefined,after,(form,afterForm)=>{
    const normalize=(converted:Any,ready:TExecutionContext):BranchResult=>withValue(converted,ready,(selected,final)=>{
     const name=(selected as TESString).value;
     if(typeof name!=='string')throw new UnsupportedAnalysisError('String.normalize open symbolic or legacy chunk form is not yet supported');
     if(name!=='NFC'&&name!=='NFD'&&name!=='NFKC'&&name!=='NFKD')return [ThrownValue(createError('RangeError',ESString('The normalization form should be one of NFC, NFD, NFKC, NFKD.'))),final];
     const text=(value as TESString).value;
     if(typeof text!=='string')throw new UnsupportedAnalysisError('String.normalize open symbolic or legacy chunk input is not yet supported');
     return [ESString(unicodeNormalize(text,name as NormalizationForm)),final];
    });
    return isUndefined(form)?normalize(ESString('NFC'),afterForm):bindNormal(convert(form,afterForm,'form'),normalize);
   })));
 });
};
