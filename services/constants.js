const TICKET_STATUSES = [
  { value: "OPEN", label: "Open" },
  { value: "IN_PROGRESS", label: "In progress" },
  { value: "WAITING_PARTS", label: "Waiting on parts" },
  { value: "NOT_REPAIRABLE", label: "Not repairable" },
  { value: "READY_TO_RETURN", label: "Ready to return" },
  { value: "DONE", label: "Done" },
];

const PRIORITIES = [
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
  { value: "URGENT", label: "Urgent" },
];

const DEPARTMENTS = [
  { value: "AUDIO", label: "Audio" },
  { value: "VIDEO", label: "Video" },
  { value: "LIGHTING", label: "Lighting" },
  { value: "BACKLINE", label: "Backline" },
  { value: "GIG_ESSENTIALS_POWER", label: "Gig Essentials / Power" },
];

const ASSET_STATUSES = [
  { value: "IN_SERVICE", label: "In service" },
  { value: "IN_REPAIR", label: "In repair" },
  { value: "OUT_OF_SERVICE", label: "Out of service" },
  { value: "READY_FOR_USE", label: "Ready for use" },
  { value: "RETIRED", label: "Retired" },
  { value: "SALVAGE", label: "Salvage / parts donor" },
];

const ASSET_CONDITIONS = [
  { value: "EXCELLENT", label: "Excellent" },
  { value: "GOOD", label: "Good" },
  { value: "FAIR", label: "Fair" },
  { value: "POOR", label: "Poor" },
  { value: "BROKEN", label: "Broken" },
];

const WORK_REQUEST_SOURCES = [
  { value: "INTERNAL_USER", label: "Internal user" },
  { value: "PORTAL", label: "Portal" },
  { value: "MANUAL", label: "Manual" },
];

const WORK_REQUEST_STATUSES = [
  { value: "NEW", label: "New" },
  { value: "APPROVED", label: "Approved" },
  { value: "DECLINED", label: "Declined" },
  { value: "CONVERTED", label: "Converted" },
];

const PM_FREQUENCY_TYPES = [
  { value: "DAILY", label: "Daily" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Monthly" },
  { value: "METER", label: "Meter based" },
];

const PURCHASE_ORDER_STATUSES = [
  { value: "DRAFT", label: "Draft" },
  { value: "ORDERED", label: "Ordered" },
  { value: "RECEIVED", label: "Received" },
  { value: "CANCELED", label: "Canceled" },
];

const INVENTORY_TRANSACTION_TYPES = [
  { value: "ADJUSTMENT", label: "Adjustment" },
  { value: "RECEIPT", label: "Receive stock" },
  { value: "TICKET_USE", label: "Deduct to ticket" },
  { value: "PURCHASE_ORDER_RECEIPT", label: "PO receipt" },
];

function enumValues(options) {
  return new Set(options.map((option) => option.value));
}

module.exports = {
  TICKET_STATUSES,
  PRIORITIES,
  DEPARTMENTS,
  ASSET_STATUSES,
  ASSET_CONDITIONS,
  WORK_REQUEST_SOURCES,
  WORK_REQUEST_STATUSES,
  PM_FREQUENCY_TYPES,
  PURCHASE_ORDER_STATUSES,
  INVENTORY_TRANSACTION_TYPES,
  TICKET_STATUS_VALUES: enumValues(TICKET_STATUSES),
  PRIORITY_VALUES: enumValues(PRIORITIES),
  DEPARTMENT_VALUES: enumValues(DEPARTMENTS),
  ASSET_STATUS_VALUES: enumValues(ASSET_STATUSES),
  ASSET_CONDITION_VALUES: enumValues(ASSET_CONDITIONS),
  WORK_REQUEST_SOURCE_VALUES: enumValues(WORK_REQUEST_SOURCES),
  WORK_REQUEST_STATUS_VALUES: enumValues(WORK_REQUEST_STATUSES),
  PM_FREQUENCY_TYPE_VALUES: enumValues(PM_FREQUENCY_TYPES),
  PURCHASE_ORDER_STATUS_VALUES: enumValues(PURCHASE_ORDER_STATUSES),
  INVENTORY_TRANSACTION_TYPE_VALUES: enumValues(INVENTORY_TRANSACTION_TYPES),
};
