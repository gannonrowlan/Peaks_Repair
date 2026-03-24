const reportsService = require("../services/reports.service");
const { orgId } = require("./helpers");

exports.dashboard = async (req, res) => {
  const dashboard = await reportsService.getDashboardMetrics(orgId(req));
  return res.render("reports/dashboard", dashboard);
};
