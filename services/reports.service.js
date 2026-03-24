const pool = require("../db/pool");

async function getDashboardMetrics(organizationId) {
  const [[overview]] = await pool.query(
    `SELECT
        SUM(CASE WHEN status NOT IN ('DONE', 'NOT_REPAIRABLE') THEN 1 ELSE 0 END) AS open_tickets,
        AVG(
          CASE
            WHEN status NOT IN ('DONE', 'NOT_REPAIRABLE')
            THEN TIMESTAMPDIFF(HOUR, created_at, UTC_TIMESTAMP())
            ELSE NULL
          END
        ) AS avg_open_ticket_age_hours,
        SUM(CASE WHEN status = 'NOT_REPAIRABLE' THEN 1 ELSE 0 END) AS not_repairable_count,
        SUM(CASE WHEN status = 'DONE' THEN 1 ELSE 0 END) AS done_count
     FROM tickets
     WHERE organization_id = ?`,
    [organizationId]
  );

  const [[pmAndInventory]] = await pool.query(
    `SELECT
        (SELECT COUNT(*)
         FROM pm_plans
         WHERE organization_id = ?
           AND active = 1
           AND next_due_at IS NOT NULL
           AND next_due_at <= UTC_TIMESTAMP() + INTERVAL 7 DAY) AS pm_due_soon_count,
        (SELECT COUNT(*)
         FROM parts_catalog
         WHERE organization_id = ?
           AND active = 1
           AND quantity_on_hand <= reorder_point) AS low_stock_parts_count,
        (SELECT COUNT(*)
         FROM work_requests
         WHERE organization_id = ?
           AND status IN ('NEW', 'APPROVED')) AS request_backlog_count`,
    [organizationId, organizationId, organizationId]
  );

  const [ticketsByStatus] = await pool.query(
    `SELECT status, COUNT(*) AS total
     FROM tickets
     WHERE organization_id = ? AND status NOT IN ('DONE', 'NOT_REPAIRABLE')
     GROUP BY status
     ORDER BY total DESC, status`,
    [organizationId]
  );

  const [ticketsByDepartment] = await pool.query(
    `SELECT department, COUNT(*) AS total
     FROM tickets
     WHERE organization_id = ?
     GROUP BY department
     ORDER BY total DESC, department`,
    [organizationId]
  );

  const [ticketsByPriority] = await pool.query(
    `SELECT priority, COUNT(*) AS total
     FROM tickets
     WHERE organization_id = ?
     GROUP BY priority
     ORDER BY total DESC, priority`,
    [organizationId]
  );

  const [lowStockParts] = await pool.query(
    `SELECT id, sku, part_name, quantity_on_hand, reorder_point
     FROM parts_catalog
     WHERE organization_id = ?
       AND active = 1
       AND quantity_on_hand <= reorder_point
     ORDER BY quantity_on_hand ASC, part_name
     LIMIT 10`,
    [organizationId]
  );

  const [duePmPlans] = await pool.query(
    `SELECT
        pm.id,
        pm.plan_name,
        pm.next_due_at,
        a.asset_tag,
        a.equipment_name AS asset_name
     FROM pm_plans pm
     JOIN assets a
       ON a.id = pm.asset_id
      AND a.organization_id = pm.organization_id
     WHERE pm.organization_id = ?
       AND pm.active = 1
       AND pm.next_due_at IS NOT NULL
       AND pm.next_due_at <= UTC_TIMESTAMP() + INTERVAL 7 DAY
     ORDER BY pm.next_due_at ASC
     LIMIT 10`,
    [organizationId]
  );

  const [requestBacklog] = await pool.query(
    `SELECT
        id,
        title,
        status,
        priority,
        created_at
     FROM work_requests
     WHERE organization_id = ?
       AND status IN ('NEW', 'APPROVED')
     ORDER BY created_at ASC
     LIMIT 10`,
    [organizationId]
  );

  return {
    overview: {
      openTickets: Number(overview?.open_tickets || 0),
      avgOpenTicketAgeHours: Number(overview?.avg_open_ticket_age_hours || 0),
      notRepairableCount: Number(overview?.not_repairable_count || 0),
      doneCount: Number(overview?.done_count || 0),
      pmDueSoonCount: Number(pmAndInventory?.pm_due_soon_count || 0),
      lowStockPartsCount: Number(pmAndInventory?.low_stock_parts_count || 0),
      requestBacklogCount: Number(pmAndInventory?.request_backlog_count || 0),
    },
    ticketsByStatus,
    ticketsByDepartment,
    ticketsByPriority,
    lowStockParts,
    duePmPlans,
    requestBacklog,
  };
}

module.exports = {
  getDashboardMetrics,
};
