const fs = require("fs");
const path = require("path");

function backupBudgetOnce(file) {
  if (!file || !fs.existsSync(file)) return false;
  const backup = path.join(path.dirname(file), "budget.backup-1.6.json");
  if (fs.existsSync(backup)) return false;
  fs.copyFileSync(file, backup);
  return true;
}

module.exports = { backupBudgetOnce };
