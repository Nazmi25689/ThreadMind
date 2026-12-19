import assert from 'node:assert/strict'
import {conversations} from '../src/canvas/conversations.js'
const messages=[
 {type:'event_msg',payload:{type:'user_message',message:'不应重复'}},
 {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'采用离线方案'}]}},
 {type:'response_item',payload:{type:'function_call_output',content:'工具内容'}},
 {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'收到'}]}}
]
assert.equal(conversations('codex.jsonl',messages.map(m=>JSON.stringify(m)).join('\n'))[0].text,'用户：采用离线方案\nAI：收到')
const node=(parent,role,text)=>({parent,message:{author:{role},content:{parts:[text]}}})
const exported={id:'A',title:'对话',current_node:'z',mapping:{
 a:node(null,'system','系统'),b:node('a','user','原话'),x:node('b','assistant','旧分支'),z:node('b','assistant','当前分支')}}
assert.equal(conversations('ChatGPT.json',JSON.stringify([exported]))[0].text,'用户：原话\nAI：当前分支')
exported.mapping.b.parent='z'
assert.throws(()=>conversations('a.json',JSON.stringify(exported)))
assert.throws(()=>conversations('a.jsonl','{"bad":'))
assert.throws(()=>conversations('a.json','{"key":"not a message"}'))
console.log('Codex, ChatGPT active path, malformed JSON and cycle rejection OK')
