-- Fictional demo data (Maple Grove etc.) + auto workspace for each new login.
create or replace function public.seed_demo(ws uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  mg uuid; cr uuid; ht uuid;
  r_roof uuid; r_leak uuid; r_status uuid; r_agm uuid; r_snow uuid; r_dryer uuid;
begin
  insert into clients(workspace_id,name,corp_number,address,units,contact_name,contact_email,contact_phone,color,notes)
  values (ws,'Maple Grove Condominiums','OCSCC No. 9999 (demo)','120 Maple Grove Way, Ottawa ON (fictional)',84,'Dana Whitfield','dana@maplegrove.example','613-555-0142','#8b5cf6','Demo client. Board meets 2nd Tuesday monthly.')
  returning id into mg;
  insert into clients(workspace_id,name,corp_number,address,units,contact_name,contact_email,contact_phone,color,notes)
  values (ws,'Cedar Ridge Towers','OCSCC No. 9998 (demo)','45 Cedar Ridge Cres, Kanata ON (fictional)',156,'Marcus Bell','marcus@cedarridge.example','613-555-0177','#ec4899','Demo client. Two towers, shared garage.')
  returning id into cr;
  insert into clients(workspace_id,name,corp_number,address,units,contact_name,contact_email,contact_phone,color,notes)
  values (ws,'Heron Terrace','OCSCC No. 9997 (demo)','8 Heron Terrace, Orleans ON (fictional)',32,'Priya Nair','priya@herontrace.example','613-555-0109','#14b8a6','Demo client. Townhouse corporation.')
  returning id into ht;

  insert into requests(workspace_id,client_id,title,description,category,urgency,status,unit,due_date,position)
  values (ws,mg,'Roof membrane repair – Building B','Board approved getting 3 quotes for the leaking section above units 401–404.','quotes','high','in_progress','B-401',current_date+10,1) returning id into r_roof;
  insert into requests(workspace_id,client_id,title,description,category,urgency,status,unit,due_date,position)
  values (ws,mg,'Water leak into unit 212 ceiling','Owner reported active drip from unit above. Plumber dispatch + insurance notice needed.','maintenance','urgent','new','212',current_date+1,2) returning id into r_leak;
  insert into requests(workspace_id,client_id,title,description,category,urgency,status,unit,due_date,position)
  values (ws,mg,'Status certificate – unit 307 sale','Buyer''s lawyer requested status certificate. 10-day statutory deadline.','records','high','new','307',current_date+8,3) returning id into r_status;
  insert into requests(workspace_id,client_id,title,description,category,urgency,status,due_date,position)
  values (ws,cr,'AGM notice package','Prepare preliminary notice of meeting and proxy forms for the spring AGM.','notices','normal','waiting',current_date+21,4) returning id into r_agm;
  insert into requests(workspace_id,client_id,title,description,category,urgency,status,due_date,position)
  values (ws,cr,'Snow removal contract renewal','Current contract ends this season; compare 3 vendors.','quotes','normal','new',current_date+30,5) returning id into r_snow;
  insert into requests(workspace_id,client_id,title,description,category,urgency,status,due_date,position)
  values (ws,ht,'Dryer vent cleaning – all units','Annual dryer vent cleaning; book vendor and send owner notice.','maintenance','low','done',current_date-3,6) returning id into r_dryer;
  insert into requests(workspace_id,client_id,title,description,category,urgency,status,due_date,position)
  values (ws,ht,'File updated notice of change with LAT','Board director changed; file within 30 days.','filings','high','in_progress',current_date+12,7);

  insert into quotes(workspace_id,request_id,contractor,contact,amount,includes_hst,timeline,warranty,scope,recommended) values
  (ws,r_roof,'Summit Roofing Ltd. (demo)','info@summitroofing.example',18450,false,'2 weeks, start in 10 days','10 yr workmanship','Remove and replace 1,200 sq ft membrane, new flashing at parapet',true),
  (ws,r_roof,'Capital Peak Roofers (demo)','quotes@capitalpeak.example',21900,false,'3 weeks, start in 4 weeks','15 yr workmanship','Full section replacement incl. insulation boards',false),
  (ws,r_roof,'Rideau Roof Repair (demo)','hello@rideauroof.example',16200,false,'1 week, start next month','5 yr workmanship','Patch and recoat membrane only',false),
  (ws,r_snow,'Northfield Snow Co. (demo)','bids@northfield.example',14800,true,'Nov–Apr season','n/a','Plowing + salting, 5cm trigger',false),
  (ws,r_snow,'Valley Grounds (demo)','office@valleygrounds.example',13250,true,'Nov–Apr season','n/a','Plowing + salting, 7cm trigger',false);

  insert into approvals(workspace_id,client_id,request_id,kind,title,what_done,why,draft,urgent,source) values
  (ws,mg,r_leak,'email','Dispatch plumber to unit 212 leak','Drafted a dispatch email to the on-call plumber and a heads-up to the owner of unit 312.','Active leak — every hour adds damage and the insurer wants prompt mitigation.',
   E'Hi Riverside Plumbing,\n\nPlease attend 120 Maple Grove Way, unit 312, today for an active leak into unit 212 below. Access via the superintendent (613-555-0150).\n\nPlease send photos and your report to us when complete.\n\nThank you,\nCatherine – Lavender Condo Support, on behalf of Maple Grove Condominiums',true,'demo'),
  (ws,mg,r_status,'records','Status certificate request – unit 307','Pulled the unit ledger, budget, reserve fund study and insurance certificate into one package.','Statutory 10-day deadline from the request date.',
   E'Status certificate package for unit 307 is ready for review:\n• Form 13 (draft)\n• Current budget & reserve fund study summary\n• Insurance certificate\n• No arrears on the unit ledger\n\nOnce approved I will send it to the buyer''s lawyer.',true,'demo'),
  (ws,mg,r_roof,'quote','Recommend Summit Roofing for Building B roof','Collected 3 quotes and compared price, warranty and timeline.','Summit is mid-priced with a 10-year warranty and the soonest start; Rideau is cheapest but only patches.',
   E'Dear Board,\n\nWe received three quotes for the Building B roof membrane:\n• Summit Roofing – $18,450 + HST, 10-yr warranty, starts in 10 days (recommended)\n• Capital Peak – $21,900 + HST, 15-yr warranty, starts in 4 weeks\n• Rideau Roof Repair – $16,200 + HST, patch only, 5-yr warranty\n\nPlease reply to approve Summit Roofing so we can book the work.\n\nCatherine',false,'demo'),
  (ws,cr,r_agm,'notice','Preliminary notice of AGM – Cedar Ridge','Drafted the preliminary notice using last year''s template and the new date.','Must go out at least 20 days before the notice of meeting.',
   E'PRELIMINARY NOTICE OF MEETING\nCedar Ridge Towers (demo)\n\nThe Annual General Meeting will be held on [date] at 7:00 PM in the party room. Owners who wish to submit a candidate for the board must do so in writing by [date].\n\nOn behalf of the Board of Directors',false,'demo'),
  (ws,ht,null,'maintenance','Book spring gutter cleaning – Heron Terrace','Scheduled the annual gutter cleaning on the calendar and drafted the vendor booking.','Annual task due next month.',
   E'Hi Clearflow Gutters,\n\nWe''d like to book our annual gutter cleaning for all 32 townhomes at 8 Heron Terrace for the first week of next month. Please confirm a date.\n\nThanks,\nCatherine',false,'demo');

  insert into maintenance_tasks(workspace_id,client_id,title,category,month,vendor,status) values
  (ws,mg,'Fire alarm & sprinkler annual inspection','life_safety',3,'Ottawa Fire Protection (demo)','scheduled'),
  (ws,mg,'Roof inspection','building',5,'Summit Roofing (demo)','scheduled'),
  (ws,mg,'Window washing','building',6,null,'scheduled'),
  (ws,mg,'Backflow preventer test','plumbing',7,null,'scheduled'),
  (ws,mg,'Furnace / HVAC servicing','mechanical',10,null,'scheduled'),
  (ws,mg,'Reserve fund study update (3-yr)','filings',11,null,'scheduled'),
  (ws,mg,'Snow removal contract start','grounds',11,null,'booked'),
  (ws,cr,'Garage power wash','grounds',5,null,'scheduled'),
  (ws,cr,'Elevator annual inspection (TSSA)','life_safety',4,null,'scheduled'),
  (ws,cr,'AGM','governance',4,null,'scheduled'),
  (ws,cr,'Generator load test','mechanical',9,null,'scheduled'),
  (ws,ht,'Gutter cleaning','building',5,'Clearflow Gutters (demo)','scheduled'),
  (ws,ht,'Dryer vent cleaning','life_safety',extract(month from current_date)::int,null,'done'),
  (ws,ht,'Insurance renewal','filings',12,null,'scheduled');

  insert into activity_log(workspace_id,actor,action,entity,summary) values
  (ws,null,'seeded','workspace','Demo workspace created with fictional Maple Grove data');
end $$;
revoke all on function public.seed_demo(uuid) from public, anon, authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  insert into public.workspaces(name) values ('Lavender') returning id into ws;
  insert into public.workspace_members(workspace_id,user_id,role,display_name)
  values (ws,new.id,'owner',coalesce(new.raw_user_meta_data->>'display_name','Catherine'));
  perform public.seed_demo(ws);
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();
