'use strict';
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'motorvault.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invitations (code_hash TEXT PRIMARY KEY, issued_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL, used_at TEXT);
CREATE TABLE IF NOT EXISTS vehicles (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, make TEXT NOT NULL, model TEXT NOT NULL, year INTEGER, trim TEXT, plate TEXT, fuel_type TEXT NOT NULL DEFAULT 'petrol', transmission TEXT, mileage INTEGER NOT NULL DEFAULT 0, power_hp INTEGER, color TEXT, nickname TEXT, vin TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS fuel (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE, date TEXT NOT NULL, mileage INTEGER NOT NULL, liters REAL NOT NULL, total REAL NOT NULL, full_tank INTEGER NOT NULL DEFAULT 1, station TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS services (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE, date TEXT NOT NULL, mileage INTEGER NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'maintenance', cost REAL NOT NULL DEFAULT 0, interval_km INTEGER, interval_months INTEGER, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE, date TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'other', title TEXT NOT NULL, amount REAL NOT NULL, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS idx_vehicles_user ON vehicles(user_id);
CREATE INDEX IF NOT EXISTS idx_fuel_user_vehicle ON fuel(user_id,vehicle_id,date);
CREATE INDEX IF NOT EXISTS idx_services_user_vehicle ON services(user_id,vehicle_id,date);
CREATE INDEX IF NOT EXISTS idx_expenses_user_vehicle ON expenses(user_id,vehicle_id,date);
CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at);
`);

app.disable('x-powered-by');
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'", 'https://unpkg.com'], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'], fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:', 'blob:'], connectSrc: ["'self'"], objectSrc: ["'none'"], upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null } } }));
app.use(express.json({limit:'7mb'}));
app.use('/api/v2/unlock', rateLimit({ windowMs: 15*60*1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api/auth', rateLimit({ windowMs: 15*60*1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api', (req,res,next) => {
  if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
    const origin = req.headers.origin;
    if (origin) {
      try { if (new URL(origin).host !== req.headers.host) return res.status(403).json({error:'Заявката е отказана (origin).'}); }
      catch { return res.status(403).json({error:'Невалиден origin.'}); }
    }
  }
  next();
});
function fail(res,msg,status=400){return res.status(status).json({error:msg});}
function str(x,max=150){return typeof x === 'string' ? x.trim().slice(0,max) : '';}
function pos(x, max=1e9) {let n=Number(x);return Number.isFinite(n)&&n>=0&&n<=max?n:null;}
function int(x,max=1e9){let n=pos(x,max);return n!==null&&Number.isInteger(n)?n:null;}
function date(x){return typeof x==='string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x+'T00:00:00Z')) && new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x ? x : null;}
const hash = t => crypto.createHash('sha256').update(t).digest('hex');
const random = () => crypto.randomBytes(24).toString('base64url');
const cookies = req => Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split('=').map(decodeURIComponent)).filter(x=>x.length===2));
function setSession(res, user){
  const token=random();
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').run(hash(token),user.id,Date.now()+30*86400000);
  res.cookie('mv_session',token,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',maxAge:30*86400000});
}
function auth(req,res,next){
  const token=cookies(req).mv_session;
  if(!token) return fail(res,'Влез в профила си.',401);
  const row=db.prepare('SELECT u.id,u.name,u.email,u.role,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(hash(token));
  if(!row||row.expires_at<Date.now()) return fail(res,'Сесията е изтекла.',401);
  const flags=db.prepare('SELECT disabled FROM users WHERE id=?').get(row.id);if(flags?.disabled)return fail(res,'Профилът е деактивиран.',403);
  const locked=db.prepare('SELECT locked FROM sessions WHERE token_hash=?').get(hash(token));
  if(locked?.locked && !['/api/v2/unlock','/api/v2/lock-status','/api/me','/api/auth/logout'].includes(req.path))return fail(res,'APP_LOCKED',423);
  req.user={id:row.id,name:row.name,email:row.email,role:row.role};next();
}
function owner(req,res){
  const id=int(req.params.id);if(!id) { fail(res,'Невалиден автомобил.');return null; }
  const v=db.prepare('SELECT * FROM vehicles WHERE id=? AND user_id=?').get(id,req.user.id);
  if(!v){fail(res,'Автомобилът не е намерен.',404);return null;}return v;
}
function ownVehicle(req,res,id) {
  const v=db.prepare('SELECT id FROM vehicles WHERE id=? AND user_id=?').get(id,req.user.id);
  if(!v){fail(res,'Автомобилът не е намерен.',404);return false;}return true;
}
function handle(fn){return(req,res)=>{try {fn(req,res);}catch(e){if(e.code?.startsWith('SQLITE_CONSTRAINT')) return fail(res,'Конфликт или невалидни свързани данни.');console.error(e);return fail(res,'Вътрешна грешка.',500);}};}
function stats(userId){
  const vehicles=db.prepare('SELECT COUNT(*) n FROM vehicles WHERE user_id=?').get(userId).n;
  const fuel=db.prepare('SELECT COALESCE(SUM(total),0) cost,COALESCE(SUM(liters),0) liters,COUNT(*) n FROM fuel WHERE user_id=?').get(userId);
  const service=db.prepare('SELECT COALESCE(SUM(cost),0) cost,COUNT(*) n FROM services WHERE user_id=?').get(userId);
  const expense=db.prepare('SELECT COALESCE(SUM(amount),0) cost,COUNT(*) n FROM expenses WHERE user_id=?').get(userId);
  const monthly=db.prepare(`SELECT ym,round(sum(fuel),2) fuel,round(sum(service),2) service,round(sum(expense),2) expense FROM (
    SELECT substr(date,1,7) ym,total fuel,0 service,0 expense FROM fuel WHERE user_id=?
    UNION ALL SELECT substr(date,1,7),0,cost,0 FROM services WHERE user_id=?
    UNION ALL SELECT substr(date,1,7),0,0,amount FROM expenses WHERE user_id=?
  ) GROUP BY ym ORDER BY ym DESC LIMIT 12`).all(userId,userId,userId).reverse();
  return {vehicles, fuel, service, expense, total: fuel.cost+service.cost+expense.cost,monthly};
}
function timeline(uid, vehicleId){
  const vsql=vehicleId?' AND vehicle_id=@vehicle_id':'';
  const args=vehicleId?{user_id:uid,vehicle_id:vehicleId}:{user_id:uid};
  return [...db.prepare(`SELECT id,vehicle_id,date,'fuel' kind,'Зареждане' title,total amount,notes FROM fuel WHERE user_id=@user_id${vsql}`).all(args),
    ...db.prepare(`SELECT id,vehicle_id,date,'service' kind,title,cost amount,notes FROM services WHERE user_id=@user_id${vsql}`).all(args),
    ...db.prepare(`SELECT id,vehicle_id,date,'expense' kind,title,amount,notes FROM expenses WHERE user_id=@user_id${vsql}`).all(args),
    ...db.prepare(`SELECT id,vehicle_id,record_date date,kind,title,cost amount,'' notes FROM vault_records WHERE user_id=@user_id${vsql}`).all(args)]
    .sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id).slice(0,60);
}
app.get('/api/bootstrap',handle((req,res)=>{
  res.json({needsSetup:db.prepare('SELECT COUNT(*) n FROM users').get().n===0,registrationEnabled:true,brand:'MotorVault'});
}));
app.post('/api/auth/setup',handle((req,res)=>{
  if(db.prepare('SELECT COUNT(*) n FROM users').get().n!==0) return fail(res,'Първоначалната настройка вече е направена.',403);
  if(!process.env.SETUP_KEY || str(req.body.setupKey,200)!==process.env.SETUP_KEY) return fail(res,'Невалиден SETUP_KEY.',403);
  const name=str(req.body.name,80),email=str(req.body.email,254).toLowerCase(),password=req.body.password;
  if(name.length<2||!/^\S+@\S+\.\S+$/.test(email)||typeof password!=='string'||password.length<10||password.length>128) return fail(res,'Попълни име, имейл и парола (поне 10 символа).');
  const result=db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run(name,email,bcrypt.hashSync(password,12),'admin');
  setSession(res,{id:result.lastInsertRowid});res.json({ok:true});
}));
app.post('/api/auth/register',handle((req,res)=>{
  const name=str(req.body.name,80),email=str(req.body.email,254).toLowerCase(),password=req.body.password,code=str(req.body.code,150);
  if(name.length<2||!/^\S+@\S+\.\S+$/.test(email)||typeof password!=='string'||password.length<10||password.length>128||!code) return fail(res,'Провери данните и кода за покана. Паролата трябва да е поне 10 символа.');
  const invitation=db.prepare('SELECT * FROM invitations WHERE code_hash=? AND used_at IS NULL AND expires_at>?').get(hash(code),Date.now());
  if(!invitation) return fail(res,'Невалидна или изтекла покана.',403);
  const transaction=db.transaction(()=>{
    const r=db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run(name,email,bcrypt.hashSync(password,12),'user');
    db.prepare('UPDATE invitations SET used_at=CURRENT_TIMESTAMP WHERE code_hash=? AND used_at IS NULL').run(hash(code));return r.lastInsertRowid;
  });
  const id=transaction();setSession(res,{id});res.json({ok:true});
}));
app.post('/api/auth/login',handle((req,res)=>{
  const email=str(req.body.email,254).toLowerCase(),password=req.body.password;
  const user=db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if(!user||typeof password!=='string'||!bcrypt.compareSync(password,user.password_hash)) return fail(res,'Грешен имейл или парола.',401);
  setSession(res,user);res.json({ok:true});
}));
app.post('/api/auth/logout',auth,handle((req,res)=>{
  const token=cookies(req).mv_session;
  if(token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(token));
  res.clearCookie('mv_session',{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/'});res.json({ok:true});
}));
app.get('/api/me',auth,handle((req,res)=>res.json({user:req.user})));
app.patch('/api/me',auth,handle((req,res)=>{
  const name=str(req.body.name,80);if(name.length<2)return fail(res,'Името е прекалено кратко.');
  db.prepare('UPDATE users SET name=? WHERE id=?').run(name,req.user.id);res.json({ok:true});
}));
app.post('/api/me/password',auth,handle((req,res)=>{
  const old=req.body.currentPassword,updated=req.body.newPassword;
  const u=db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.user.id);
  if(typeof old!=='string'||!bcrypt.compareSync(old,u.password_hash))return fail(res,'Старата парола е грешна.',403);
  if(typeof updated!=='string'||updated.length<10||updated.length>128)return fail(res,'Новата парола трябва да е 10–128 символа.');
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(updated,12),req.user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(req.user.id,hash(cookies(req).mv_session));res.json({ok:true});
}));
app.post('/api/invitations',auth,handle((req,res)=>{
  if(req.user.role!=='admin')return fail(res,'Само администраторът може да кани потребители.',403);
  const code=random();db.prepare('INSERT INTO invitations(code_hash,issued_by,expires_at) VALUES (?,?,?)').run(hash(code),req.user.id,Date.now()+7*86400000);
  res.json({code,expiresInDays:7});
}));
app.get('/api/admin/users',auth,handle((req,res)=>{
  if(req.user.role!=='admin')return fail(res,'Нямаш достъп.',403);
  res.json({users:db.prepare('SELECT id,name,email,role,created_at FROM users ORDER BY id').all()});
}));
app.get('/api/vehicles',auth,handle((req,res)=>{
  const vehicles=db.prepare('SELECT * FROM vehicles WHERE user_id=? ORDER BY created_at DESC,id DESC').all(req.user.id);
  const byVehicle=db.prepare('SELECT vehicle_id,COUNT(*) n,COALESCE(SUM(total),0) amount FROM fuel WHERE user_id=? GROUP BY vehicle_id').all(req.user.id);
  res.json({vehicles,fillStats:byVehicle});
}));
function vehicleFields(b){
  const make=str(b.make,55),model=str(b.model,80),year=b.year===''||b.year==null?null:int(b.year,2100),mileage=int(b.mileage??0),power_hp=b.power_hp===''||b.power_hp==null?null:int(b.power_hp,5000);
  if(!make||!model||mileage===null||(year!==null&&(year<1886||year>2100))||b.year!==''&&b.year!=null&&year===null||b.power_hp!==''&&b.power_hp!=null&&power_hp===null) return null;
  return {make,model,year,mileage,power_hp,trim:str(b.trim,100),plate:str(b.plate,30),fuel_type:str(b.fuel_type,30)||'petrol',transmission:str(b.transmission,60),color:str(b.color,50),nickname:str(b.nickname,80),vin:str(b.vin,30),notes:str(b.notes,3000)};
}
app.post('/api/vehicles',auth,handle((req,res)=>{
  const v=vehicleFields(req.body);if(!v)return fail(res,'Провери марката, модела, годината и километража.');
  const keys=Object.keys(v);const r=db.prepare(`INSERT INTO vehicles(user_id,${keys.join(',')}) VALUES(?,${keys.map(()=>'?').join(',')})`).run(req.user.id,...Object.values(v));res.json({ok:true,id:r.lastInsertRowid});
}));
app.put('/api/vehicles/:id',auth,handle((req,res)=>{
  if(!owner(req,res))return;
  const v=vehicleFields(req.body);if(!v)return fail(res,'Невалидни данни за автомобила.');
  const keys=Object.keys(v);db.prepare(`UPDATE vehicles SET ${keys.map(k=>k+'=?').join(',')} WHERE id=? AND user_id=?`).run(...Object.values(v),Number(req.params.id),req.user.id);res.json({ok:true});
}));
app.delete('/api/vehicles/:id',auth,handle((req,res)=>{
  if(!owner(req,res))return;
  const media=db.prepare('SELECT filename FROM vault_media WHERE vehicle_id=? AND user_id=?').all(Number(req.params.id),req.user.id);
  db.prepare('DELETE FROM vehicles WHERE id=? AND user_id=?').run(Number(req.params.id),req.user.id);
  for(const item of media){try{fs.unlinkSync(path.join(DATA_DIR,'media',item.filename))}catch{}}
  res.json({ok:true});
}));
app.get('/api/vehicles/:id/details',auth,handle((req,res)=>{
  const v=owner(req,res);if(!v)return;
  const id=v.id,uid=req.user.id;
  const fuel=db.prepare('SELECT * FROM fuel WHERE vehicle_id=? AND user_id=? ORDER BY date DESC,id DESC LIMIT 200').all(id,uid);
  const services=db.prepare('SELECT * FROM services WHERE vehicle_id=? AND user_id=? ORDER BY date DESC,id DESC LIMIT 200').all(id,uid);
  const expenses=db.prepare('SELECT * FROM expenses WHERE vehicle_id=? AND user_id=? ORDER BY date DESC,id DESC LIMIT 200').all(id,uid);
  const historical=db.prepare('SELECT mileage,liters,total,full_tank,date FROM fuel WHERE vehicle_id=? AND user_id=? ORDER BY mileage ASC,id ASC').all(id,uid);
  let calculations=[];
  for(let i=1;i<historical.length;i++){
    const prior=historical[i-1],curr=historical[i];if(curr.full_tank&&prior.full_tank&&curr.mileage>prior.mileage){
      // Consecutive full-tank records only: an estimate, not guaranteed if partial fills were omitted.
      calculations.push({date:curr.date,consumption:100*curr.liters/(curr.mileage-prior.mileage)});
    }
  }
  const avg=calculations.length?calculations.reduce((a,x)=>a+x.consumption,0)/calculations.length:null;
  const due=services.filter(s=>s.interval_km||s.interval_months).map(s=>{
    const dueKm=s.interval_km?s.mileage+s.interval_km:null;
    const dueDate=s.interval_months?new Date(s.date+'T12:00:00Z'):null;
    if(dueDate)dueDate.setUTCMonth(dueDate.getUTCMonth()+s.interval_months);
    const dueISO=dueDate?dueDate.toISOString().slice(0,10):null;
    return {...s,dueKm,dueDate:dueISO,kmRemaining:dueKm===null?null:dueKm-v.mileage};
  }).filter((s,i,a)=>a.findIndex(x=>x.title.toLowerCase()===s.title.toLowerCase())===i);
  res.json({vehicle:v,fuel,services,expenses,estimatedConsumption:avg,consumptionSamples:calculations.length,due});
}));
const records={
 fuel:{table:'fuel',fields:['date','mileage','liters','total','full_tank','station','notes']},
 services:{table:'services',fields:['date','mileage','title','category','cost','interval_km','interval_months','notes']},
 expenses:{table:'expenses',fields:['date','type','title','amount','notes']}
};
function recordData(type,b){
  const dt=date(b.date);if(!dt)return null;
  if(type==='fuel'){
    const mileage=int(b.mileage),liters=pos(b.liters,100000),total=pos(b.total,1e9);
    if(mileage===null||!liters||total===null)return null;
    return {date:dt,mileage,liters,total,full_tank:b.full_tank===false||b.full_tank===0?0:1,station:str(b.station,150),notes:str(b.notes,2000)};
  }
  if(type==='services'){
    const mileage=int(b.mileage),cost=pos(b.cost??0,1e9),title=str(b.title,150),interval_km=b.interval_km===''||b.interval_km==null?null:int(b.interval_km),interval_months=b.interval_months===''||b.interval_months==null?null:int(b.interval_months,1200);
    if(mileage===null||cost===null||!title||(interval_km!==null&&!interval_km)||(interval_months!==null&&!interval_months))return null;
    return {date:dt,mileage,title,category:str(b.category,60)||'maintenance',cost,interval_km,interval_months,notes:str(b.notes,2000)};
  }
  const amount=pos(b.amount,1e9),title=str(b.title,150);
  if(amount===null||!title)return null;
  return {date:dt,type:str(b.type,50)||'other',title,amount,notes:str(b.notes,2000)};
}
for(const type of Object.keys(records)){
  const {table}=records[type];
  app.post(`/api/${type}`,auth,handle((req,res)=>{
    const vehicleId=int(req.body.vehicle_id);if(!vehicleId||!ownVehicle(req,res,vehicleId))return;
    const d=recordData(type,req.body);if(!d)return fail(res,'Липсват или са невалидни полета.');
    const keys=Object.keys(d);const r=db.prepare(`INSERT INTO ${table}(user_id,vehicle_id,${keys.join(',')}) VALUES(?,?,${keys.map(()=>'?').join(',')})`).run(req.user.id,vehicleId,...Object.values(d));
    if(type!=='expenses'&&d.mileage!=null)db.prepare('UPDATE vehicles SET mileage=MAX(mileage,?) WHERE id=? AND user_id=?').run(d.mileage,vehicleId,req.user.id);
    res.json({ok:true,id:r.lastInsertRowid});
  }));
  app.delete(`/api/${type}/:id`,auth,handle((req,res)=>{
    const id=int(req.params.id);if(!id)return fail(res,'Невалиден запис.');
    const result=db.prepare(`DELETE FROM ${table} WHERE id=? AND user_id=?`).run(id,req.user.id);
    if(!result.changes)return fail(res,'Записът не е намерен.',404);res.json({ok:true});
  }));
}
app.get('/api/dashboard',auth,handle((req,res)=>{
  const s=stats(req.user.id);
  const allVehicles=db.prepare('SELECT id,make,model,nickname,mileage,year FROM vehicles WHERE user_id=? ORDER BY id DESC').all(req.user.id);
  res.json({...s,vehiclesList:allVehicles,timeline:timeline(req.user.id,null).slice(0,10)});
}));
app.get('/api/timeline',auth,handle((req,res)=>{
  const vehicleId=req.query.vehicle_id?int(req.query.vehicle_id):null;
  if(req.query.vehicle_id&&(!vehicleId||!ownVehicle(req,res,vehicleId)))return;
  res.json({timeline:timeline(req.user.id,vehicleId)});
}));
app.get('/api/export',auth,handle((req,res)=>{
  const uid=req.user.id;
  const data={exportedAt:new Date().toISOString(),app:'MotorVault',user:{name:req.user.name,email:req.user.email},vehicles:db.prepare('SELECT * FROM vehicles WHERE user_id=?').all(uid),fuel:db.prepare('SELECT * FROM fuel WHERE user_id=?').all(uid),services:db.prepare('SELECT * FROM services WHERE user_id=?').all(uid),expenses:db.prepare('SELECT * FROM expenses WHERE user_id=?').all(uid)};
  // Password hashes and session tokens are never exported.
  res.setHeader('Content-Disposition',`attachment; filename="motorvault-backup-${new Date().toISOString().slice(0,10)}.json"`);
  res.setHeader('Content-Type','application/json; charset=utf-8');res.send(JSON.stringify(data,null,2));
}));
require('./extension')({app,db,auth,handle,fail,int,str,date,DATA_DIR,hash,cookies});
require('./ultimate')({app,db,auth,handle,fail,int,str});
require('./admin-data')({app,db,auth,handle,fail,int,str});
app.use(express.static(path.join(__dirname,'public'),{index:'index.html',maxAge: '0',setHeaders(res,file){if(/\.(?:css|js|html)$/.test(file))res.setHeader('Cache-Control','no-cache, must-revalidate')}}));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,req,res,next)=>{console.error(err);fail(res,'Невалидна заявка.',400)});
setInterval(()=>{try{db.prepare('DELETE FROM sessions WHERE expires_at<?').run(Date.now());db.prepare('DELETE FROM invitations WHERE expires_at<?').run(Date.now());}catch(e){console.error(e)}},3600000).unref();
app.listen(PORT,'0.0.0.0',()=>console.log(`MotorVault ready on port ${PORT}`));
