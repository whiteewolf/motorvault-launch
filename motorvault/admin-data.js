 'use strict';
const bcrypt = require('bcryptjs');
module.exports = ({app,db,auth,handle,fail,int,str}) => {
 // Strict allowlist: never use client-provided table names in SQL.
 const TABLES={
  fuel:['Гориво','date','station','total'],
  services:['Сервиз','date','title','cost'],
  expenses:['Разходи','date','title','amount'],
  vault_records:['Разширени записи','record_date','title','cost'],
  vault_media:['Снимки и документи','created_at','label',null],
  vault_budget:['Бюджети и цели','created_at','name','amount'],
  mv3_items:['Проверки, бележки, календар','record_date','title','amount'],
  mv3_journeys:['Пътувания','started_at','from_name',null]
 };
 db.exec(`CREATE TABLE IF NOT EXISTS mv_admin_trash (
  trash_id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  table_name TEXT NOT NULL, original_id INTEGER NOT NULL,
  vehicle_id INTEGER, title TEXT NOT NULL, snapshot TEXT NOT NULL,
  deleted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  restored_at TEXT
 );
 CREATE INDEX IF NOT EXISTS idx_mv_admin_trash_user ON mv_admin_trash(user_id,deleted_at);
 `);
 const audit=(uid,act,detail='')=>db.prepare('INSERT INTO vault_log(user_id,action,details) VALUES(?,?,?)').run(uid,act,String(detail).slice(0,200));
 const admin=(req,res)=>{if(req.user.role!=='admin'){fail(res,'Само администратор.',403);return false;}return true;};
 function validTable(b){const name=str(b,35);return Object.prototype.hasOwnProperty.call(TABLES,name)?name:null;}
 const label=(table,row)=>{
  const [category,dt,title,price]=TABLES[table];
  const detail=String(row[title]||row.kind||row.filename||'Запис').slice(0,100);
  return `${category}: ${detail}${row[dt]?' · '+String(row[dt]).slice(0,16):''}`;
 };
 app.get('/api/admin/data-manager',auth,handle((req,res)=>{
  if(!admin(req,res))return;
  const uid=req.user.id,table=validTable(req.query.table),vid=req.query.vehicle_id?int(req.query.vehicle_id):null;
  if(req.query.vehicle_id && !vid)return fail(res,'Невалиден автомобил.');
  if(vid&&!db.prepare('SELECT id FROM vehicles WHERE id=? AND user_id=?').get(vid,uid))return fail(res,'Това не е твой автомобил.',404);
  const vehicles=db.prepare('SELECT id,make,model,nickname FROM vehicles WHERE user_id=? ORDER BY make,model').all(uid);
  const types=Object.entries(TABLES).map(([name,[label]])=>({name,label}));
  const entries=[];
  for(const name of (table?[table]:Object.keys(TABLES))){
    const where=vid?' AND vehicle_id=@vid':'';
    const rows=db.prepare(`SELECT * FROM ${name} WHERE user_id=@uid${where} ORDER BY id DESC LIMIT 300`).all({uid,...(vid?{vid}:{})});
    for(const row of rows) entries.push({id:row.id,table:name,vehicle_id:row.vehicle_id||null,title:label(name,row),date:row.date||row.record_date||row.started_at||row.created_at||'',kind:row.kind||row.type||'',amount:row.total??row.cost??row.amount??null});
  }
  entries.sort((a,b)=>String(b.date).localeCompare(String(a.date))||b.id-a.id);
  const trash=db.prepare('SELECT trash_id,table_name,original_id,vehicle_id,title,deleted_at FROM mv_admin_trash WHERE user_id=? AND restored_at IS NULL ORDER BY trash_id DESC LIMIT 200').all(uid);
  res.json({vehicles,types,entries:entries.slice(0,350),trash,counts:{found:entries.length,trash:trash.length}});
 }));
 app.post('/api/admin/data-manager/delete',auth,handle((req,res)=>{
  if(!admin(req,res))return;
  const table=validTable(req.body?.table),id=int(req.body?.id);
  if(!table||!id)return fail(res,'Невалиден тип или запис.');
  if(req.body?.confirmation!=='ИЗТРИЙ')return fail(res,'Напиши ИЗТРИЙ за потвърждение.');
  const password=req.body?.password;
  const u=db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.user.id);
  if(typeof password!=='string'||!bcrypt.compareSync(password,u.password_hash))return fail(res,'Грешна парола.',403);
  const deleted=db.transaction(()=>{
   const row=db.prepare(`SELECT * FROM ${table} WHERE id=? AND user_id=?`).get(id,req.user.id);
   if(!row)return null;
   const info=db.prepare('INSERT INTO mv_admin_trash(user_id,table_name,original_id,vehicle_id,title,snapshot) VALUES(?,?,?,?,?,?)').run(req.user.id,table,id,row.vehicle_id||null,label(table,row),JSON.stringify(row));
   db.prepare(`DELETE FROM ${table} WHERE id=? AND user_id=?`).run(id,req.user.id);
   if(table==='vault_media')db.prepare('UPDATE vehicles SET cover_image=NULL WHERE user_id=? AND cover_image=?').run(req.user.id,String(id));
   audit(req.user.id,'admin.data.trash',`${table}:${id}`);
   return info.lastInsertRowid;
  })();
  if(!deleted)return fail(res,'Записът не е намерен.',404);
  res.json({ok:true,trash_id:deleted});
 }));
 app.post('/api/admin/data-manager/restore',auth,handle((req,res)=>{
  if(!admin(req,res))return;
  const trashId=int(req.body?.trash_id);if(!trashId)return fail(res,'Невалиден запис.');
  const result=db.transaction(()=>{
   const item=db.prepare('SELECT * FROM mv_admin_trash WHERE trash_id=? AND user_id=? AND restored_at IS NULL').get(trashId,req.user.id);
   if(!item||!validTable(item.table_name))return 'missing';
   const row=JSON.parse(item.snapshot);
   if(row.vehicle_id&&!db.prepare('SELECT id FROM vehicles WHERE id=? AND user_id=?').get(row.vehicle_id,req.user.id))return 'vehicle_missing';
   const names=Object.keys(row).filter(k=>/^[a-z_]+$/.test(k));
   const existing=db.prepare(`SELECT id FROM ${item.table_name} WHERE id=?`).get(row.id);
   if(existing)return 'conflict';
   db.prepare(`INSERT INTO ${item.table_name} (${names.join(',')}) VALUES (${names.map(()=>'?').join(',')})`).run(...names.map(k=>row[k]));
   db.prepare('UPDATE mv_admin_trash SET restored_at=CURRENT_TIMESTAMP WHERE trash_id=? AND user_id=?').run(trashId,req.user.id);
   audit(req.user.id,'admin.data.restore',`${item.table_name}:${item.original_id}`);
   return 'ok';
  })();
  if(result==='missing')return fail(res,'Не е намерен запис в кошчето.',404);
  if(result==='vehicle_missing')return fail(res,'Първо възстанови автомобила, към който е записът.',409);
  if(result==='conflict')return fail(res,'Съществува нов запис със същия ID. Възстановяването е спряно, за да не презапише данни.',409);
  res.json({ok:true});
 }));
};
