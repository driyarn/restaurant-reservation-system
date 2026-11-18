import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {contactRoutes} from '../src/features/contact/routes.js';
const valid={name:'Alex Santos',email:'alex@example.com',subject:'Event inquiry',message:'Can we book a celebration?'};
function fixture(options={}){const sent=[];const app=express();app.use(express.json());app.use('/api',contactRoutes({config:{},sendMail:async mail=>{sent.push(mail);},...options}));app.use((err,req,res,next)=>res.status(err.status||500).json({error:{code:err.code,message:err.message}}));return {app,sent};}
test('contact sends validated plaintext only to fixed restaurant inbox',async()=>{const f=fixture();const r=await request(f.app).post('/api/contact').send(valid);assert.equal(r.status,202);assert.equal(f.sent.length,1);assert.equal(f.sent[0].to,'krabkrusty479@gmail.com');assert.equal(f.sent[0].replyTo,'alex@example.com');assert.match(f.sent[0].text,/Alex Santos/);assert.match(f.sent[0].text,/Can we book/);assert.equal(f.sent[0].html,undefined);assert.doesNotMatch(JSON.stringify(r.body),/SMTP|password|secret/);});
for(const bad of [{email:'a\r\nBcc:b@example.com'},{to:'other@example.com'},{subject:'x\r\nBcc:test'},{message:''},{message:'a'.repeat(2001)}])test('invalid contact input cannot send mail '+JSON.stringify(bad).slice(0,65),async()=>{const f=fixture();const r=await request(f.app).post('/api/contact').send({...valid,...bad});assert.equal(r.status,400);assert.equal(f.sent.length,0);});
test('disabled SMTP and provider failure return safe errors without claiming success',async()=>{for(const sendMail of [null,async()=>{throw Error('smtp private credential');}]){const f=fixture({sendMail});const r=await request(f.app).post('/api/contact').send(valid);assert.equal(r.status,503);assert.doesNotMatch(JSON.stringify(r.body),/private credential/);}});
test('contact limits repeated submissions per client',async()=>{const f=fixture();for(let i=0;i<5;i++)assert.equal((await request(f.app).post('/api/contact').send(valid)).status,202);assert.equal((await request(f.app).post('/api/contact').send(valid)).status,429);assert.equal(f.sent.length,5);});
