\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(20261201, 1);

SELECT to_regclass('workforce.demo_seed_records') IS NOT NULL AS seeded \gset
\if :seeded
\else
  \echo 'Temizlenecek kayıtlı demo yüklemesi bulunamadı.'
  ROLLBACK;
  \quit
\endif

-- Protect the dependency check and deletion from concurrent application writes.
LOCK TABLE workforce.account, workforce.team, workforce.workforce_user,
  workforce.team_membership, workforce.shift, workforce.work_order,
  workforce.work_order_status_history, workforce.work_order_outbox,
  notification.notification IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP VIEW demo_orders_to_remove AS
SELECT record_id AS id, work_order_code AS code
FROM workforce.demo_seed_records WHERE entity = 'order';

CREATE TEMP VIEW demo_people_to_remove AS
SELECT record_id AS id FROM workforce.demo_seed_records WHERE entity = 'person';

CREATE TEMP VIEW demo_teams_to_remove AS
SELECT record_id AS id FROM workforce.demo_seed_records WHERE entity = 'team';

DO $$
BEGIN
  IF EXISTS (SELECT FROM workforce.work_order w JOIN demo_teams_to_remove t ON t.id = w.team_id
             WHERE w.id NOT IN (SELECT id FROM demo_orders_to_remove))
     OR EXISTS (SELECT FROM workforce.work_order_status_history h JOIN demo_teams_to_remove t ON t.id = h.team_id
                WHERE h.work_order_id NOT IN (SELECT id FROM demo_orders_to_remove))
     OR EXISTS (SELECT FROM workforce.team_membership m JOIN demo_teams_to_remove t ON t.id = m.team_id
                WHERE m.workforce_user_id NOT IN (SELECT id FROM demo_people_to_remove)) THEN
    RAISE EXCEPTION 'Demo ekiplerine bağlı demo dışı kayıtlar var. Temizlik iptal edildi.';
  END IF;

  -- Demo accounts, like any other account, must not leave the system without an active admin.
  IF NOT EXISTS (
    SELECT FROM workforce.account a WHERE a.is_active AND a.role = 'ADMIN'
    AND NOT EXISTS (SELECT FROM workforce.demo_seed_records d WHERE d.entity = 'account' AND d.record_id = a.id)
  ) THEN
    RAISE EXCEPTION 'Temizlik sonrası aktif yönetici kalmayacak. Temizlik iptal edildi.';
  END IF;
END $$;

DELETE FROM workforce.work_order_outbox o USING demo_orders_to_remove d
WHERE o.payload #>> '{workOrder,id}' = d.id::text;

DELETE FROM notification.notification n
WHERE n.workforce_user_id IN (SELECT id FROM demo_people_to_remove)
   OR EXISTS (
     SELECT FROM demo_orders_to_remove d
     WHERE (n.type = 'WORK_ORDER_ASSIGNED' AND n.title = 'Ekibinize iş emri atandı: ' || d.code)
        OR (n.type = 'WORK_ORDER_OVERDUE' AND n.title = 'İş emri gecikti: ' || d.code)
   );

-- Status history and memberships of deleted demo rows cascade.
DELETE FROM workforce.work_order w USING demo_orders_to_remove d WHERE w.id = d.id;
DELETE FROM workforce.shift s USING workforce.demo_seed_records d WHERE d.entity = 'shift' AND s.id = d.record_id;
DELETE FROM workforce.workforce_user u USING demo_people_to_remove d WHERE u.id = d.id;
DELETE FROM workforce.team t USING demo_teams_to_remove d WHERE t.id = d.id;
DELETE FROM workforce.account a USING workforce.demo_seed_records d WHERE d.entity = 'account' AND a.id = d.record_id;

DROP VIEW demo_orders_to_remove, demo_people_to_remove, demo_teams_to_remove;
DROP TABLE workforce.demo_seed_records;
COMMIT;
