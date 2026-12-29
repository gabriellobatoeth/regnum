/**
 * O transcodificador Basis (Apache-2.0) monta suas pontes C++↔JS com `new Function`, o que exigiria
 * 'unsafe-eval' na CSP. Aqui essas duas pontes viram closures equivalentes; nada mais é alterado.
 */
const PATCHES: [string, string][] = [
  [
    'let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);args.push(invokerFnBody);var invokerFn=newFunc(Function,args)(...closureArgs);',
    `var invokerFn=function(...given){if(given.length!==argCount-2){throwBindingError('function '+humanName+' called with '+given.length+' arguments, expected '+(argCount-2))}
var destructors=needsDestructorStack?[]:null,self,wired=[],call=[cppTargetFunc];if(isClassMethodFunc){self=argTypes[1]['toWireType'](destructors,this);call.push(self)}
for(var i=0;i<argCount-2;++i){wired[i]=argTypes[i+2]['toWireType'](destructors,given[i]);call.push(wired[i])}
var rv=cppInvokerFunc(...call);if(needsDestructorStack){runDestructors(destructors)}else{for(var i=isClassMethodFunc?1:2;i<argTypes.length;++i){if(argTypes[i].destructorFunction!==null){argTypes[i].destructorFunction(i===1?self:wired[i-2])}}}
if(returns)return argTypes[0]['fromWireType'](rv)};`,
  ],
  [
    'params.push(functionBody);var invokerFunction=newFunc(Function,params)(...args);',
    `var invokerFunction=(obj,func,destructorsRef,ptr)=>{var argv=[],at=0;for(var i=0;i<argCount;++i){argv.push(types[i]['readValueFromPointer'](ptr+at));at+=types[i]['argPackAdvance']}
var rv=kind===1?new func(...argv):kind===0?func.call(obj,...argv):func.call(...argv);if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv)};`,
  ],
];

export function staticBasisTranscoder(source: string): string {
  let out = source;
  for (const [from, to] of PATCHES) {
    if (out.split(from).length !== 2) throw new Error('basis_transcoder.js mudou: revise apps/web/build/basis.ts');
    out = out.replace(from, () => to);
  }
  return `/* Basis Universal transcoder, Apache-2.0, Binomial LLC. Modificado: sem geração dinâmica de código. */\n${out}`;
}
