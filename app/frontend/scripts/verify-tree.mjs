import assert from 'node:assert/strict'
import { arrangeTree, buildTree } from '../src/canvas/tree-layout.js'

const cards = {
  a: {branch:'画布 / 层级'},
  b: {},
  c: {branch:'画布／交互'},
  d: {},
  e: {},
  f: {},
  g: {},
}
const edges = [['a','b','续写'],['b','c','关联'],['e','d','续写'],['d','e','续写'],
  ['a','f','续写'],['c','f','续写'],['a','g','续写']]
const input = [['开发','验证'],[['a','b','c','d','e','f'],['g']],cards,edges]
const snapshot = structuredClone(input)
const {root,all} = buildTree(...input)
assert.deepEqual(input,snapshot)
assert.equal(root.count,7)
assert.equal(all.get('b').parent.id,'a')
assert.equal(all.get('a').parent.title,'层级')
assert.equal(all.get('c').parent.title,'交互')
assert.equal(all.get('c').parent.parent,all.get('a').parent.parent)
assert.equal(all.get('f').parent.id,'t0')
assert.equal(all.get('g').parent.id,'t1')

const sameBranch = buildTree(['开发'],[['a','b','c']],{
  a:{branch:'开发 / 画布'}, b:{branch:'开发／画布'}, c:{branch:'开发/画布'}
},[['a','b','续写'],['b','c','续写'],['b','c','续写']])
assert.equal(sameBranch.all.get('b').parent.id,'a')
assert.equal(sameBranch.all.get('c').parent.id,'b')

for (const right of [false,true]) {
  const nodes = [...all.values()]
  nodes.forEach((n,i)=>Object.assign(n,{w:130+i*13,h:45+i%3*19,control:n.children.length>0}))
  arrangeTree(root,right,30,64)
  for(const [i,n] of nodes.entries()){
    if(n.parent)assert.ok(right ? n.x>n.parent.x : n.y>n.parent.y)
    for(const peer of nodes.slice(i+1)){
      assert.ok(Math.abs(n.x-peer.x)>=(n.w+peer.w)/2+24 || Math.abs(n.y-peer.y)>=(n.h+peer.h)/2+24)
    }
  }
}
console.log('Tree layout: hierarchy, cycles, shared edges, both orientations and spacing OK')
