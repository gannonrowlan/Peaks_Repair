const bcrypt = require("bcrypt");
const pool = require("../db/pool");

exports.getChangePassword = (req, res) => {
  res.render("account/change_password", { error: null });
};

exports.postChangePassword = async (req, res) => {
  const organization_id = req.session.user.organization_id;
  const user_id = req.session.user.id;

  const currentPassword = String(req.body.current_password || "");
  const newPassword = String(req.body.new_password || "");
  const confirmPassword = String(req.body.confirm_password || "");

  if (newPassword.length < 8) {
    return res.status(400).render("account/change_password", { error: "New password must be at least 8 characters." });
  }
  if (newPassword !== confirmPassword) {
    return res.status(400).render("account/change_password", { error: "New passwords do not match." });
  }

  const [[user]] = await pool.query(
    `SELECT password_hash
     FROM users
     WHERE organization_id = ? AND id = ?
     LIMIT 1`,
    [organization_id, user_id]
  );

  if (!user) return res.status(404).send("User not found");

  const ok = await bcrypt.compare(currentPassword, user.password_hash);
  if (!ok) {
    return res.status(401).render("account/change_password", { error: "Current password is incorrect." });
  }

  const sameAsCurrent = await bcrypt.compare(newPassword, user.password_hash);
  if (sameAsCurrent) {
    return res.status(400).render("account/change_password", { error: "New password must be different from your current password." });
  }
  
  const hash = await bcrypt.hash(newPassword, 12);

  await pool.query(
    `UPDATE users
     SET password_hash = ?, must_change_password = 0
     WHERE organization_id = ? AND id = ?`,
    [hash, organization_id, user_id]
  );

  // update session so they don't get redirected again
  req.session.user.must_change_password = false;

  return res.redirect("/tickets");
};
