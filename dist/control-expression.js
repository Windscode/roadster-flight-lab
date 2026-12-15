// A notation for the existing height graph. The runtime still accepts only
// validated data. Parenthesisation preserves order, including floating-point
// rounding and side effects of stateful nodes. No expression is executed here.
import {HEIGHT_TEMPLATES,validateHeightAlgorithm} from './bounded-height-controller.js';

const aliases={e:'error',h:'height',r:'targetHeight',v:'verticalSpeed',t:'time',dt:'dt'};
const signs={add:'+',sub:'-',mul:'*',div:'/'};
const maxLength=4096,word=/[A-Za-z][A-Za-z0-9_]*/y,literal=/(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

export function parseFormula(text,base=HEIGHT_TEMPLATES.pd){
  if(typeof text!=='string'||text.length>maxLength)throw RangeError('≤ 4096 characters');
  let p=0,depth=0,count=0;
  function reject(message,at=p){
    const error=new SyntaxError(`${message}  ·  @${at+1}`);
    error.at=at;
    throw error;
  }
  function skip(){while(p<text.length&&/\s/.test(text[p]))p++;}
  function eat(symbol){
    skip();
    if(text[p]!==symbol)return false;
    p++;
    return true;
  }
  function need(symbol){if(!eat(symbol))reject(`需要 / expected “${symbol}”`);}
  function match(pattern){
    skip();
    pattern.lastIndex=p;
    const token=pattern.exec(text)?.[0];
    if(token)p+=token.length;
    return token;
  }
  function scalar(){
    need(',');
    const sign=eat('-')?-1:1;
    const token=match(literal);
    if(!token)reject('需要常数 / literal required');
    return sign*Number(token);
  }
  function atom(){
    if(++count>160||++depth>40)reject('表达式过大 / expression too large');
    let node;
    if(eat('(')){
      node=expression();
      need(')');
    }else if(eat('-')){
      const input=atom();
      node=input.op==='const'?{op:'const',value:-input.value}:{op:'sub',args:[{op:'const',value:0},input]};
    }else{
      const value=match(literal);
      if(value)node={op:'const',value:Number(value)};
      else{
        const start=p,id=match(word);
        if(!id)reject('需要数值、信号或括号 / expected value, signal or “(”');
        if(Object.hasOwn(aliases,id)||Object.values(aliases).includes(id))node={op:'input',name:aliases[id]??id};
        else{
          if(!['min','max','clamp','integrate','filter'].includes(id))reject('未知信号或函数 / unknown name “'+id.slice(0,20)+'”',start);
          need('(');
          const input=expression(),op=id;
          if(op==='min'||op==='max'){
            need(',');
            node={op,args:[input,expression()]};
          }else if(op==='clamp')node={op,input,min:scalar(),max:scalar()};
          else{
            const parameter=scalar(),slot=scalar();
            node={op,slot,[op==='integrate'?'limit':'tau']:parameter,input};
          }
          need(')');
        }
      }
    }
    depth--;
    return node;
  }
  function product(){
    let a=atom();
    while(true){
      const op=eat('*')?'mul':eat('/')?'div':null;
      if(!op)return a;
      a={op,args:[a,atom()]};
    }
  }
  function expression(){
    let a=product();
    while(true){
      const op=eat('+')?'add':eat('-')?'sub':null;
      if(!op)return a;
      a={op,args:[a,product()]};
    }
  }
  const root=expression();
  skip();
  if(p!==text.length)reject('多余字符，乘法请用 * / unexpected token, multiply with *');
  return validateHeightAlgorithm({...base,root});
}

export function printFormula(algorithm){
  const {root}=validateHeightAlgorithm(algorithm).algorithm;
  function format(node,outer=0){
    const {op,args}=node;
    if(op==='input')return Object.keys(aliases).find(key=>aliases[key]===node.name);
    if(op==='const')return String(node.value);
    if(op==='integrate'||op==='filter')return `${op}(${format(node.input)}, ${node.limit??node.tau}, ${node.slot})`;
    if(op==='clamp')return `clamp(${format(node.input)}, ${node.min}, ${node.max})`;
    if(op==='min'||op==='max')return `${op}(${format(args[0])}, ${format(args[1])})`;
    const level=op==='add'||op==='sub'?1:2;
    const expression=`${format(args[0],level)} ${signs[op]} ${format(args[1],level+1)}`;
    return level<outer?'('+expression+')':expression;
  }
  return format(root);
}

// Expose the two sliders only when their meaning and units are unambiguous.
export function pdGains({root}){
  if(root.op!=='sub')return null;
  const [p,d]=root.args;
  const factor=(node,name)=>node.op==='mul'&&node.args[0].op==='const'&&node.args[1].name===name?node.args[0].value:null;
  const kp=factor(p,'error'),kd=factor(d,'verticalSpeed');
  return kp===null||kd===null?null:{kp,kd};
}
