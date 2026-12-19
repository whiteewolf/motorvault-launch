 'use strict';
(function(){
 const managerRoute='admindata';
 const htmlEsc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let filter={vehicle_id:'',table:''},busy=false;
 const heading=`<div class="eyebrow">ADMIN HQ / DATA OPERATIONS</div><h1>Data Manager & Recovery</h1><p class="muted">Поправяй сгрешени данни по автомобили, категории и записи. Изтритото отива в кошчето.</p>`;
 const baseRoute=routeTo;
 routeTo=async function(r,vid){if(r===managerRoute){
   if(state.user?.role!=='admin'){toast('Само администратор.',true);return;}
   state.route=r;$('#sidebar').classList.remove('open');$('#breadcrumb').textContent='ADMIN DATA MANAGER';
   document.querySelectorAll('.nav-item').forEach(x=>x.classList.toggle('active',x.dataset.route===r));
   await loadManager();return;
  }return baseRoute(r,vid)};
 async function loadManager(){
  if(busy)return;busy=true;
  $('#main').innerHTML=heading+'<section class="panel">Зареждане…</section>';
  try{
   const qs=new URLSearchParams();if(filter.vehicle_id)qs.set('vehicle_id',filter.vehicle_id);if(filter.table)qs.set('table',filter.table);
   const data=await api('/admin/data-manager?'+qs.toString());
   const carOptions='<option value="">Всички мои автомобили</option>'+data.vehicles.map(v=>`<option value="${Number(v.id)}" ${filter.vehicle_id===String(v.id)?'selected':''}>${htmlEsc(v.nickname||v.make+' '+v.model)}</option>`).join('');
   const typeOptions='<option value="">Всички типове записи</option>'+data.types.map(t=>`<option value="${htmlEsc(t.name)}" ${filter.table===t.name?'selected':''}>${htmlEsc(t.label)}</option>`).join('');
   const names=Object.fromEntries(data.vehicles.map(v=>[v.id,v.nickname||v.make+' '+v.model]));
   const entries=data.entries.map(x=>`<tr><td><strong>${htmlEsc(x.title)}</strong><small>${htmlEsc(x.kind)}</small></td><td>${htmlEsc(names[x.vehicle_id]||'Общ запис')}</td><td>${htmlEsc(String(x.date).slice(0,16))}</td><td>${x.amount===null?'—':Number(x.amount).toFixed(2)+' €'}</td><td><button class="btn small danger" data-adm-delete="${htmlEsc(x.table)}:${Number(x.id)}" data-label="${htmlEsc(x.title)}">Изтрий</button></td></tr>`).join('');
   const trash=data.trash.map(x=>`<tr><td><strong>${htmlEsc(x.title)}</strong><small>${htmlEsc(x.table)} · #${Number(x.original_id)}</small></td><td>${htmlEsc(x.deleted_at)}</td><td><button class="btn small" data-adm-restore="${Number(x.trash_id)}">Възстанови</button></td></tr>`).join('');
   $('#main').innerHTML=heading+`<div class="metric-grid">${metric('Активни записи',data.counts.found,'До 350 резултата на страница','database')}${metric('В кошчето',data.counts.trash,'Възстановими записи','rotate-ccw')}</div><section class="panel">${panelHead('Избери какво да коригираш','Това са САМО твоите данни; чуждите профили са недостъпни.')}<div class="mv-admin-filters"><label>Автомобил<select id="adm-vehicle">${carOptions}</select></label><label>Категория<select id="adm-type">${typeOptions}</select></label><button class="btn" id="adm-refresh">Обнови</button></div><div class="data-table-wrap"><table class="data-table"><thead><tr><th>Запис</th><th>Автомобил</th><th>Дата</th><th>Сума</th><th>Действие</th></tr></thead><tbody>${entries||'<tr><td colspan="5">Няма записи по избрания филтър.</td></tr>'}</tbody></table></div><p class="help">Изтриването може да промени финансовите статистики и графики. Не променя автоматично ръчно въведения километраж на автомобила.</p></section><section class="panel">${panelHead('Кошче / Recovery Center','Можеш да възстановиш изтрити записи, докато автомобилът все още съществува.')}<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Запис</th><th>Изтрит на</th><th>Действие</th></tr></thead><tbody>${trash||'<tr><td colspan="3">Кошчето е празно.</td></tr>'}</tbody></table></div><p class="help">Снимките остават на диска при преместване в кошчето, за да могат да бъдат възстановени. За допълнителна сигурност пази резервно копие на целия Railway Volume.</p></section>`;
   iconsUpdate();
  }catch(err){$('#main').innerHTML=heading+`<div class="panel">${htmlEsc(err.message)}</div>`;toast(err.message,true)}finally{busy=false;}
 }
 const originalAdmin=renderAdmin;
 renderAdmin=async function(...args){const result=await originalAdmin(...args);if(state.user?.role==='admin'){
  const panel=document.createElement('section');panel.className='panel';panel.innerHTML=panelHead('Data Manager & Recovery','Изтривай сгрешени записи за собствените си коли и ги възстановявай от кошчето.')+'<button class="btn primary" data-route="admindata">🗂️ Отвори Data Manager</button>';
  $('#main').prepend(panel);iconsUpdate();
 }return result;};
 // The event listener is in capture phase, consistent with the existing app controls.
 document.addEventListener('change',e=>{if(state.route!==managerRoute)return;if(e.target.id==='adm-vehicle'){filter.vehicle_id=e.target.value;loadManager();}if(e.target.id==='adm-type'){filter.table=e.target.value;loadManager();}},true);
 document.addEventListener('click',async e=>{
  if(state.route!==managerRoute)return;
  const btn=e.target.closest('[data-adm-delete],[data-adm-restore],#adm-refresh');if(!btn)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(btn.id==='adm-refresh')return loadManager();
  if(btn.dataset.admRestore){if(!confirm('Да възстановя ли този запис?'))return;try{await api('/admin/data-manager/restore',{method:'POST',body:{trash_id:Number(btn.dataset.admRestore)}});toast('Записът е възстановен.');await loadManager();}catch(err){toast(err.message,true);}return;}
  const [table,id]=btn.dataset.admDelete.split(':');
  const name=btn.dataset.label;
  openModal('Потвърди изтриването',`<p class="muted">Записът ще бъде преместен в кошчето: <strong>${htmlEsc(name)}</strong></p>${field('Парола на профила','password','',{type:'password',required:true,autocomplete:'current-password'})}${field('Напиши ИЗТРИЙ','confirmation','',{required:true,placeholder:'ИЗТРИЙ'})}`,'Премести в кошчето',async form=>{
   await api('/admin/data-manager/delete',{method:'POST',body:{table,id:Number(id),password:form.password,confirmation:form.confirmation}});
  });
 },true);
})();
