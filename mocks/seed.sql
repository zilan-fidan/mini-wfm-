\set ON_ERROR_STOP on
BEGIN;
SET LOCAL TIME ZONE 'Europe/Istanbul';
SELECT pg_advisory_xact_lock(20261201, 1);

SELECT to_regclass('workforce.demo_seed_records') IS NOT NULL AS seeded \gset
\if :seeded
  \echo 'Demo zaten yüklü.'
  ROLLBACK;
  \quit
\endif

-- Refuse an older or conflicting seed rather than guessing which rows it owns.
DO $$
BEGIN
  IF EXISTS (SELECT FROM workforce.account WHERE username = 'demo.admin') THEN
    RAISE EXCEPTION 'demo.admin mevcut, ancak demo kayıt envanteri bulunamadı.';
  END IF;
END $$;

CREATE TABLE workforce.demo_seed_records (
  entity text NOT NULL,
  record_id integer NOT NULL,
  work_order_code text,
  PRIMARY KEY (entity, record_id)
);

CREATE TEMP TABLE demo_calendar ON COMMIT DROP AS
SELECT current_date AS today, date_trunc('week', now())::date AS monday,
       date_trunc('month', now())::date AS month_start;

-- bcrypt hash of the documented demo password. Load only into a development database.
INSERT INTO workforce.account (username, password_hash, role, is_active, session_version)
SELECT username, '$2b$10$doRmG67wH8Dp8KZd9aegHuKmVQ4fScv//jNkEotOYMWzrD26KEIoG',
       role::workforce.account_role_enum, active, session_version
FROM (VALUES ('demo.admin','ADMIN',true,0), ('demo.planlayici','PLANNER',true,2),
             ('demo.izleyici','VIEWER',true,0), ('demo.pasif','VIEWER',false,1))
  AS a(username,role,active,session_version);

CREATE TEMP VIEW demo_actors AS
SELECT (SELECT id FROM workforce.account WHERE username = 'demo.admin') AS admin_id,
       (SELECT id FROM workforce.account WHERE username = 'demo.planlayici') AS planner_id;

CREATE TEMP TABLE demo_teams ON COMMIT DROP AS
SELECT * FROM (VALUES
  (1,'Demo · Anadolu Elektrik','Sayaç ve pano bakımı',true),
  (2,'Demo · Avrupa Altyapı','Hat ve erişim kontrolleri',true),
  (3,'Demo · Gece Müdahale','Gece saha müdahalesi',true),
  (4,'Demo · Mobil Destek','Toplu vardiya ve rotasyon denemeleri',true),
  (5,'Demo · Kayıtsız Bölge',NULL,true),
  (6,'Demo · Arşiv','Tarihsel saha ekibi',false)
) AS t(k,name,description,active);

INSERT INTO workforce.team (name,description,is_active,created_at,updated_at)
SELECT name,description,active,'2026-01-01 00:00+03','2026-01-01 00:00+03' FROM demo_teams;

CREATE TEMP VIEW demo_team_ids AS
SELECT d.k,t.id,t.name FROM demo_teams d JOIN workforce.team t USING (name);

CREATE TEMP TABLE demo_people ON COMMIT DROP AS
SELECT * FROM (VALUES
  (1,'Ece','Yılmaz',1,true), (2,'Oğuz','Şahin',1,true), (3,'Derya','Akın',1,false),
  (4,'İpek','Koç',2,true), (5,'Mert','Kaya',2,true), (6,'Ada','Çelik',2,true),
  (7,'Selin','Demir',3,true), (8,'Arda','Aydın',3,true),
  (9,'Naz','Öztürk',4,true), (10,'Deniz','Işık',4,true), (11,'Cem','Güneş',4,true),
  (12,'Seda','Aslan',NULL,true), (13,'Bora','Er',NULL,false), (14,'Elif','Öz',6,false)
) AS p(k,first_name,last_name,team_key,active)
UNION ALL
SELECT n, (ARRAY['Defne','Can','Ekin','Yağmur','Umut','İrem'])[(n - 15) % 6 + 1],
       (ARRAY['Kurt','Bulut','Tekin'])[(n - 15) / 6 + 1], (n % 3) + 1, true
FROM generate_series(15,32) n;

INSERT INTO workforce.workforce_user
  (name,lastname,register_number,phone,is_active,team_id,created_at,updated_at)
SELECT first_name,last_name,'DEMO-' || lpad(p.k::text,3,'0'),
       CASE WHEN p.k % 3 <> 0 THEN '5000000' || lpad(p.k::text,3,'0') END,
       active,t.id,'2026-01-01 00:00+03','2026-01-01 00:00+03'
FROM demo_people p LEFT JOIN demo_team_ids t ON t.k = p.team_key;

CREATE TEMP VIEW demo_user_ids AS
SELECT p.k,u.id,u.name,u.lastname,u.is_active,u.team_id
FROM demo_people p JOIN workforce.workforce_user u
  ON u.register_number = 'DEMO-' || lpad(p.k::text,3,'0');

-- The membership trigger inserted current memberships. Backdate demo rows only.
UPDATE workforce.team_membership m
SET started_at = CASE WHEN u.k = 6 THEN c.monday + time '12:00'
                       ELSE least(c.monday - 28, date '2026-01-01')::timestamp END
FROM demo_user_ids u CROSS JOIN demo_calendar c
WHERE m.workforce_user_id = u.id AND m.ended_at IS NULL;

INSERT INTO workforce.team_membership (workforce_user_id,team_id,started_at,ended_at)
SELECT u.id,t.id,least(c.monday - 28,date '2026-01-01')::timestamp,
       c.monday + time '12:00'
FROM demo_user_ids u CROSS JOIN demo_team_ids t CROSS JOIN demo_calendar c
WHERE u.k = 6 AND t.k = 1;

WITH shift_samples AS (
  SELECT k, (c.monday + d + w * 7) + time '08:00' AS starts,
         interval '8 hours' AS duration, 'Saha vardiyası'::text AS note
  FROM demo_user_ids u CROSS JOIN demo_calendar c
  CROSS JOIN generate_series(-4,1) w CROSS JOIN generate_series(0,4) d
  WHERE u.k IN (1,2,4,5,15,16,17,18)
  UNION ALL
  SELECT k, c.monday + d + time '08:00', interval '10 hours', 'Haftalık fazla mesai'
  FROM demo_user_ids u CROSS JOIN demo_calendar c CROSS JOIN generate_series(0,4) d
  WHERE u.k = 8
  UNION ALL
  SELECT k, c.monday + d + time '22:00', interval '8 hours', 'Gece ve hafta sınırı'
  FROM demo_user_ids u CROSS JOIN demo_calendar c CROSS JOIN (VALUES (2),(6)) days(d)
  WHERE u.k = 7
  UNION ALL
  SELECT k,c.monday + day_offset + time '08:00',interval '8 hours',label
  FROM demo_calendar c CROSS JOIN (VALUES
    (3,-7,'Pasif personelin geçmiş vardiyası'), (6,0,'Ekip değişimi saat 12.00'),
    (12,0,'Ekipsiz vardiya'), (14,-7,'Arşiv ekibi vardiyası')
  ) AS samples(k,day_offset,label)
  UNION ALL
  SELECT 11,c.month_start - 1 + time '22:00',interval '8 hours','Ay sınırı'
  FROM demo_calendar c
  UNION ALL
  SELECT 10, day_start, duration, note FROM (VALUES
    (timestamp '2026-10-28 10:00',interval '8 hours','Yarım gün resmî tatil'),
    (timestamp '2026-10-29 10:00',interval '8 hours','Tam gün resmî tatil'),
    (timestamp '2027-01-01 08:00',interval '8 hours','Yılbaşı resmî tatili')
  ) AS holiday(day_start,duration,note)
)
INSERT INTO workforce.shift (workforce_user_id,start_at,end_at,note,created_by_id,created_at,updated_at)
SELECT u.id,s.starts,s.starts + s.duration,s.note,a.planner_id,
       least(now(),s.starts - interval '1 day'),least(now(),s.starts - interval '1 day')
FROM shift_samples s JOIN demo_user_ids u USING (k) CROSS JOIN demo_actors a;

CREATE TEMP TABLE demo_orders ON COMMIT DROP AS
WITH samples(k,title,priority,team_key,path,due_day,reason) AS (VALUES
  (1,'Pano sıcaklık alarmı','URGENT',NULL,'OPEN',10,NULL),
  (2,'Kesinti ihbarı incelemesi','HIGH',NULL,'OPEN',-1,NULL),
  (3,'Trafo yağ seviyesi kontrolü','HIGH',1,'OPEN,ASSIGNED',-1,NULL),
  (4,'Yeraltı kablo ölçümü','URGENT',2,'OPEN,ASSIGNED,IN_PROGRESS',-2,NULL),
  (5,'Sayaç kalibrasyonu','LOW',1,'OPEN,ASSIGNED,IN_PROGRESS,COMPLETED',-1,NULL),
  (6,'Yinelenen arıza kaydı','MEDIUM',NULL,'OPEN,CANCELLED',-1,'Aynı ihbar daha önce kaydedildi.'),
  (7,'Rögar kapak kontrolü','LOW',2,'OPEN,ASSIGNED,CANCELLED',0,'Sahaya erişim izni iptal edildi.'),
  (8,'Acil jeneratör kurulumu','URGENT',3,'OPEN,ASSIGNED,IN_PROGRESS,CANCELLED',0,'Saha güvenliği nedeniyle çalışma durduruldu.'),
  (9,'Fiber hat güzergâhı','MEDIUM',2,'OPEN,ASSIGNED,OPEN',8,NULL),
  (10,'Gece aydınlatma turu','HIGH',3,'OPEN,ASSIGNED',0,NULL),
  (11,'Araç envanter kontrolü','MEDIUM',4,'OPEN,ASSIGNED',9,NULL),
  (12,'Düşük gerilim saha testi','MEDIUM',1,'OPEN,ASSIGNED,IN_PROGRESS',5,NULL),
  (13,'Rapor başlangıcındaki sayaç kaydı','LOW',1,'OPEN,ASSIGNED,IN_PROGRESS,COMPLETED',NULL,NULL),
  (14,'Rapor bitişindeki sayaç kaydı','LOW',1,'OPEN,ASSIGNED,IN_PROGRESS,COMPLETED',NULL,NULL),
  (15,'Gecikme kontrolü bekleyen iş','URGENT',3,'OPEN,ASSIGNED,IN_PROGRESS',-1,NULL)
  UNION ALL
  SELECT n, 'Periyodik saha kontrolü · ' || lpad(n::text,2,'0'),
         (ARRAY['LOW','MEDIUM','HIGH','URGENT'])[n % 4 + 1], n % 3 + 1,
         (ARRAY['OPEN,ASSIGNED,IN_PROGRESS,COMPLETED','OPEN,ASSIGNED','OPEN,ASSIGNED,IN_PROGRESS'])[n % 3 + 1],
         n % 24 - 18, NULL
  FROM generate_series(16,45) n
)
SELECT s.k, s.title, s.priority, s.reason, t.id AS team_id, t.name AS team_name,
       string_to_array(s.path,',') AS path,
       workforce.generate_work_order_code() AS code,
       due.at AS due_at,
       least(now(), due.at) - interval '3 days' AS opened_at
FROM samples s CROSS JOIN demo_calendar c LEFT JOIN demo_team_ids t ON t.k = s.team_key
CROSS JOIN LATERAL (
  SELECT (CASE s.k WHEN 13 THEN c.month_start::timestamp
                   WHEN 14 THEN (c.today + 1)::timestamp
                   ELSE c.today + s.due_day + time '00:00' END)::timestamptz AS at
) due;

INSERT INTO workforce.work_order
  (code,title,description,priority,status,team_id,due_at,version,created_by_id,created_at,updated_at,overdue_notified_at,location)
SELECT o.code,o.title,CASE WHEN o.k % 5 <> 0 THEN 'Saha kaydı ' || o.k || ' · Fotoğraf ve ölçüm sonuçları kontrol edilecek.' END,
       o.priority::workforce.work_order_priority_enum, last.status::workforce.work_order_status_enum,
       CASE WHEN last.status <> 'OPEN' THEN o.team_id END, o.due_at, cardinality(o.path),a.planner_id,
       o.opened_at,o.opened_at + (cardinality(o.path) - 1) * interval '2 hours',
       CASE WHEN o.k <> 15 AND o.due_at < now() AND last.status IN ('OPEN','ASSIGNED','IN_PROGRESS')
            THEN least(now(),o.due_at + interval '15 minutes') END,
       CASE WHEN o.k % 5 <> 0 THEN ST_SetSRID(ST_MakePoint(
         site.longitude - (o.k / 6) * 0.003,
         site.latitude + (o.k / 6) * 0.003
       ), 4326)::geography END
FROM demo_orders o CROSS JOIN demo_actors a
JOIN (VALUES
  (0, 41.0369, 28.9850), -- Beyoğlu
  (1, 40.9917, 29.0274), -- Kadıköy
  (2, 41.0220, 29.0151), -- Üsküdar
  (3, 40.9780, 28.8743), -- Bakırköy
  (4, 40.9887, 29.1237), -- Ataşehir
  (5, 41.0680, 28.9960)  -- Şişli
) AS site(slot, latitude, longitude) ON site.slot = o.k % 6
CROSS JOIN LATERAL (SELECT o.path[cardinality(o.path)] AS status) last;

INSERT INTO workforce.work_order_status_history
  (work_order_id,from_status,to_status,team_id,reason,changed_by_id,changed_at)
SELECT w.id,o.path[step.n::int - 1]::workforce.work_order_status_enum,
       step.status::workforce.work_order_status_enum,
       CASE WHEN step.status <> 'OPEN' THEN o.team_id END,
       CASE WHEN step.status = 'CANCELLED' THEN o.reason END,
       CASE WHEN o.k = 8 AND step.status = 'CANCELLED' THEN a.admin_id ELSE a.planner_id END,
       o.opened_at + (step.n - 1) * interval '2 hours'
FROM demo_orders o JOIN workforce.work_order w USING (code) CROSS JOIN demo_actors a
CROSS JOIN LATERAL unnest(o.path) WITH ORDINALITY AS step(status,n);

-- Build assignment and already-claimed overdue events from actual stored rows.
-- Membership is resolved at event time so a subsequent transfer preserves older notifications.
CREATE TEMP TABLE demo_events ON COMMIT DROP AS
WITH event_rows AS (
  SELECT o.k,w.id,w.code,w.title,w.priority,w.status,w.due_at,w.created_by_id,
         o.team_id,o.team_name,'workOrderAssigned' AS event_type,2 AS version,
         gen_random_uuid() AS event_id,o.opened_at + interval '2 hours' AS occurred_at
  FROM demo_orders o JOIN workforce.work_order w USING (code) WHERE o.path[2] = 'ASSIGNED'
  UNION ALL
  SELECT o.k,w.id,w.code,w.title,w.priority,w.status,w.due_at,w.created_by_id,
         w.team_id,CASE WHEN w.team_id IS NOT NULL THEN o.team_name END,
         'workOrderOverdue',w.version,
         (substr(d.hex,1,8) || '-' || substr(d.hex,9,4) || '-5' || substr(d.hex,14,3) || '-' ||
          substr('89ab', ((get_byte(decode(d.hex,'hex'),8) >> 4) & 3) + 1,1) ||
          substr(d.hex,18,3) || '-' || substr(d.hex,21,12))::uuid,
         w.overdue_notified_at
  FROM demo_orders o JOIN workforce.work_order w USING (code)
  CROSS JOIN LATERAL (
    SELECT encode(sha256(convert_to(
      'workOrderOverdue:' || w.id || ':' ||
      to_char(w.due_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'UTF8')),'hex') AS hex
  ) d
  WHERE w.overdue_notified_at IS NOT NULL
)
SELECT e.*,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'firstname',u.name,'lastname',u.lastname) ORDER BY u.id)
        FROM demo_user_ids u JOIN workforce.team_membership m ON m.workforce_user_id = u.id
        WHERE u.is_active AND m.team_id = e.team_id
          AND m.started_at <= e.occurred_at AND (m.ended_at IS NULL OR m.ended_at > e.occurred_at)),
        '[]'::jsonb) AS members
FROM event_rows e;

INSERT INTO notification.notification (event_id,type,workforce_user_id,title,body,created_at)
SELECT e.event_id,
       CASE e.event_type WHEN 'workOrderAssigned' THEN 'WORK_ORDER_ASSIGNED' ELSE 'WORK_ORDER_OVERDUE' END,
       member.id,
       CASE e.event_type WHEN 'workOrderAssigned' THEN 'Ekibinize iş emri atandı: ' ELSE 'İş emri gecikti: ' END || e.code,
       CASE e.event_type WHEN 'workOrderAssigned' THEN format('"%s" iş emri %s ekibine atandı.',e.title,e.team_name)
       ELSE format('"%s" iş emrinin bitiş zamanı (%s) geçti.',e.title,to_char(e.due_at,'DD.MM.YYYY HH24:MI')) END,
       e.occurred_at
FROM demo_events e CROSS JOIN LATERAL jsonb_to_recordset(e.members) AS member(id int)
WHERE NOT (e.k = 11 AND e.event_type = 'workOrderAssigned');

-- A new assignment plus a replay of an already materialized assignment.
INSERT INTO workforce.work_order_outbox (payload)
SELECT jsonb_build_object(
  'eventId',e.event_id,'eventVersion',1,'eventType',e.event_type,
  'occurredAt',e.occurred_at,'correlationId',NULL,
  'workOrder',jsonb_build_object('id',e.id,'code',e.code,'title',e.title,'version',e.version,
                               'priority',e.priority,'dueAt',e.due_at),
  'team',jsonb_build_object('id',e.team_id,'name',e.team_name),
  'members',e.members,'assignedById',e.created_by_id)
FROM demo_events e WHERE e.k IN (3,11) AND e.event_type = 'workOrderAssigned';

INSERT INTO workforce.demo_seed_records (entity, record_id, work_order_code)
SELECT 'account', id, NULL FROM workforce.account
WHERE username IN ('demo.admin','demo.planlayici','demo.izleyici','demo.pasif')
UNION ALL SELECT 'team', id, NULL FROM demo_team_ids
UNION ALL SELECT 'person', id, NULL FROM demo_user_ids
UNION ALL SELECT 'shift', s.id, NULL FROM workforce.shift s JOIN demo_user_ids u ON u.id = s.workforce_user_id
UNION ALL SELECT 'order', w.id, w.code FROM workforce.work_order w JOIN demo_orders o USING (code);

COMMIT;
