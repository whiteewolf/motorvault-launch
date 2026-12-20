'use strict';
/**
 * MotorVault status adapter: add app.use(require('./public-status-addon')({version:'2.0'}))
 * before the catch-all page route in your existing Express server. No database changes.
 * Do not enable a false locked status: set MOTORVAULT_SITE_LOCKED only if access is truly blocked server-side.
 */
const express=require('express');
module.exports=function publicStatusAddon(options={}){
 const router=express.Router();
 const levels=['operational','degraded','restoring','major','unavailable'];
 router.get('/api/public-status',(req,res)=>{
  const configured=process.env.MOTORVAULT_STATUS_LEVEL;
  const level=levels.includes(configured)?configured:'operational';
  const locked=process.env.MOTORVAULT_SITE_LOCKED==='true';
  res.set('Cache-Control','no-store');res.json({level,locked,title:String(process.env.MOTORVAULT_STATUS_MESSAGE||'').slice(0,160),updated:Date.now()});
 });
 router.get('/api/public-meta',(req,res)=>{
  res.set('Cache-Control','no-store');res.json({name:'MotorVault',version:String(options.version||'2.0').slice(0,30),headline:'Automotive Command Center'});
 });
 return router;
};
