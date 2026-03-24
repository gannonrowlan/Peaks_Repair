-- Repair Tickets / CMMS foundation bootstrap schema
-- Change the database name below if your .env DB_NAME is different.
-- Warning: this script drops and recreates the application tables.

CREATE DATABASE IF NOT EXISTS `repair_ticket_mvp`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

USE `repair_ticket_mvp`;

SET NAMES utf8mb4;
SET time_zone = '+00:00';
SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS `audit_logs`;
DROP TABLE IF EXISTS `inventory_transactions`;
DROP TABLE IF EXISTS `ticket_activity`;
DROP TABLE IF EXISTS `ticket_attachments`;
DROP TABLE IF EXISTS `ticket_notes`;
DROP TABLE IF EXISTS `ticket_parts`;
DROP TABLE IF EXISTS `work_requests`;
DROP TABLE IF EXISTS `tickets`;
DROP TABLE IF EXISTS `pm_plans`;
DROP TABLE IF EXISTS `purchase_order_items`;
DROP TABLE IF EXISTS `purchase_orders`;
DROP TABLE IF EXISTS `parts_catalog`;
DROP TABLE IF EXISTS `vendors`;
DROP TABLE IF EXISTS `assets`;
DROP TABLE IF EXISTS `locations`;
DROP TABLE IF EXISTS `users`;
DROP TABLE IF EXISTS `sessions`;
DROP TABLE IF EXISTS `organizations`;

CREATE TABLE `organizations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(150) NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `sessions` (
  `session_id` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  `expires` INT UNSIGNED NOT NULL,
  `data` MEDIUMTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin,
  PRIMARY KEY (`session_id`),
  KEY `idx_sessions_expires` (`expires`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `users` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(190) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role` ENUM('OWNER', 'ADMIN', 'MANAGER', 'TECH', 'VIEWER') NOT NULL DEFAULT 'TECH',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `must_change_password` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_users_org_email` (`organization_id`, `email`),
  KEY `idx_users_org_active_name` (`organization_id`, `is_active`, `name`),
  KEY `idx_users_org_role_name` (`organization_id`, `role`, `name`),
  CONSTRAINT `fk_users_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `locations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `code` VARCHAR(60) DEFAULT NULL,
  `parent_location_id` INT DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_locations_org_code` (`organization_id`, `code`),
  KEY `idx_locations_org_name` (`organization_id`, `name`),
  KEY `idx_locations_org_parent` (`organization_id`, `parent_location_id`),
  CONSTRAINT `fk_locations_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_locations_parent`
    FOREIGN KEY (`parent_location_id`) REFERENCES `locations` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `assets` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `asset_tag` VARCHAR(100) NOT NULL,
  `equipment_name` VARCHAR(255) NOT NULL,
  `serial_number` VARCHAR(120) DEFAULT NULL,
  `manufacturer` VARCHAR(160) DEFAULT NULL,
  `model` VARCHAR(160) DEFAULT NULL,
  `department` VARCHAR(80) DEFAULT NULL,
  `status` ENUM(
    'IN_SERVICE',
    'IN_REPAIR',
    'OUT_OF_SERVICE',
    'READY_FOR_USE',
    'RETIRED',
    'SALVAGE'
  ) NOT NULL DEFAULT 'IN_SERVICE',
  `condition` ENUM('EXCELLENT', 'GOOD', 'FAIR', 'POOR', 'BROKEN')
    NOT NULL DEFAULT 'GOOD',
  `purchase_date` DATE DEFAULT NULL,
  `purchase_price` DECIMAL(10,2) DEFAULT NULL,
  `current_location_id` INT DEFAULT NULL,
  `parent_asset_id` INT DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `qr_code_value` VARCHAR(160) NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_assets_org_asset_tag` (`organization_id`, `asset_tag`),
  UNIQUE KEY `uniq_assets_org_qr` (`organization_id`, `qr_code_value`),
  KEY `idx_assets_org_name` (`organization_id`, `equipment_name`),
  KEY `idx_assets_org_status` (`organization_id`, `status`),
  KEY `idx_assets_org_location` (`organization_id`, `current_location_id`),
  KEY `idx_assets_org_parent` (`organization_id`, `parent_asset_id`),
  CONSTRAINT `fk_assets_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_assets_location`
    FOREIGN KEY (`current_location_id`) REFERENCES `locations` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_assets_parent`
    FOREIGN KEY (`parent_asset_id`) REFERENCES `assets` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `chk_assets_purchase_price`
    CHECK (`purchase_price` IS NULL OR `purchase_price` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `vendors` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `code` VARCHAR(60) DEFAULT NULL,
  `contact_name` VARCHAR(120) DEFAULT NULL,
  `contact_email` VARCHAR(190) DEFAULT NULL,
  `phone` VARCHAR(60) DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_vendors_org_code` (`organization_id`, `code`),
  KEY `idx_vendors_org_name` (`organization_id`, `name`),
  KEY `idx_vendors_org_active` (`organization_id`, `active`),
  CONSTRAINT `fk_vendors_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `parts_catalog` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `vendor_id` INT DEFAULT NULL,
  `sku` VARCHAR(100) NOT NULL,
  `part_name` VARCHAR(180) NOT NULL,
  `manufacturer` VARCHAR(160) DEFAULT NULL,
  `quantity_on_hand` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `reorder_point` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `unit_cost` DECIMAL(10,2) DEFAULT NULL,
  `storage_location` VARCHAR(120) DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_parts_org_sku` (`organization_id`, `sku`),
  KEY `idx_parts_org_name` (`organization_id`, `part_name`),
  KEY `idx_parts_org_vendor` (`organization_id`, `vendor_id`),
  KEY `idx_parts_org_active` (`organization_id`, `active`),
  CONSTRAINT `fk_parts_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_parts_vendor`
    FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `chk_parts_quantity_on_hand`
    CHECK (`quantity_on_hand` >= 0),
  CONSTRAINT `chk_parts_reorder_point`
    CHECK (`reorder_point` >= 0),
  CONSTRAINT `chk_parts_unit_cost`
    CHECK (`unit_cost` IS NULL OR `unit_cost` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `purchase_orders` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `vendor_id` INT DEFAULT NULL,
  `created_by_user_id` INT DEFAULT NULL,
  `po_number` VARCHAR(80) NOT NULL,
  `status` ENUM('DRAFT', 'ORDERED', 'RECEIVED', 'CANCELED') NOT NULL DEFAULT 'DRAFT',
  `notes` TEXT DEFAULT NULL,
  `ordered_at` DATETIME DEFAULT NULL,
  `received_at` DATETIME DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_purchase_orders_org_number` (`organization_id`, `po_number`),
  KEY `idx_purchase_orders_org_status` (`organization_id`, `status`),
  KEY `idx_purchase_orders_org_vendor` (`organization_id`, `vendor_id`),
  CONSTRAINT `fk_purchase_orders_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_purchase_orders_vendor`
    FOREIGN KEY (`vendor_id`) REFERENCES `vendors` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_purchase_orders_created_by`
    FOREIGN KEY (`created_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `purchase_order_items` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `purchase_order_id` INT NOT NULL,
  `part_id` INT NOT NULL,
  `quantity_ordered` DECIMAL(10,2) NOT NULL,
  `quantity_received` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `unit_cost` DECIMAL(10,2) DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_purchase_order_items_org_po` (`organization_id`, `purchase_order_id`),
  KEY `idx_purchase_order_items_org_part` (`organization_id`, `part_id`),
  CONSTRAINT `fk_purchase_order_items_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_purchase_order_items_po`
    FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_purchase_order_items_part`
    FOREIGN KEY (`part_id`) REFERENCES `parts_catalog` (`id`),
  CONSTRAINT `chk_purchase_order_items_qty_ordered`
    CHECK (`quantity_ordered` > 0),
  CONSTRAINT `chk_purchase_order_items_qty_received`
    CHECK (`quantity_received` >= 0 AND `quantity_received` <= `quantity_ordered`),
  CONSTRAINT `chk_purchase_order_items_unit_cost`
    CHECK (`unit_cost` IS NULL OR `unit_cost` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `pm_plans` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `plan_name` VARCHAR(180) NOT NULL,
  `frequency_type` ENUM('DAILY', 'WEEKLY', 'MONTHLY', 'METER') NOT NULL DEFAULT 'MONTHLY',
  `frequency_interval` INT NOT NULL DEFAULT 1,
  `next_due_at` DATETIME DEFAULT NULL,
  `last_generated_at` DATETIME DEFAULT NULL,
  `active` TINYINT(1) NOT NULL DEFAULT 1,
  `instructions` TEXT DEFAULT NULL,
  `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
  `assigned_to_user_id` INT DEFAULT NULL,
  `asset_id` INT NOT NULL,
  `location_id` INT DEFAULT NULL,
  `created_by_user_id` INT DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pm_plans_org_due` (`organization_id`, `active`, `next_due_at`),
  KEY `idx_pm_plans_org_asset` (`organization_id`, `asset_id`),
  KEY `idx_pm_plans_org_location` (`organization_id`, `location_id`),
  CONSTRAINT `fk_pm_plans_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_pm_plans_asset`
    FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`),
  CONSTRAINT `fk_pm_plans_location`
    FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_pm_plans_assigned_to`
    FOREIGN KEY (`assigned_to_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_pm_plans_created_by`
    FOREIGN KEY (`created_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `chk_pm_plans_frequency_interval`
    CHECK (`frequency_interval` > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `tickets` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `created_by_user_id` INT NOT NULL,
  `reported_by_user_id` INT DEFAULT NULL,
  `assigned_to_user_id` INT DEFAULT NULL,
  `asset_id` INT DEFAULT NULL,
  `location_id` INT DEFAULT NULL,
  `work_request_id` INT DEFAULT NULL,
  `pm_plan_id` INT DEFAULT NULL,
  `equipment_name` VARCHAR(255) NOT NULL,
  `serial_number` VARCHAR(100) DEFAULT NULL,
  `source_event` VARCHAR(255) DEFAULT NULL,
  `issue_found_date` DATE DEFAULT NULL,
  `flex_out_of_service_date` DATE DEFAULT NULL,
  `flex_out_of_service_by_user_id` INT DEFAULT NULL,
  `description` TEXT,
  `repair_reason` TEXT,
  `troubleshooting_done` TEXT,
  `status_notes` TEXT,
  `parts_ordered_date` DATE DEFAULT NULL,
  `flex_removed_date` DATE DEFAULT NULL,
  `flex_removed_by_user_id` INT DEFAULT NULL,
  `flex_returned_date` DATE DEFAULT NULL,
  `flex_returned_by_user_id` INT DEFAULT NULL,
  `status` ENUM(
    'OPEN',
    'IN_PROGRESS',
    'WAITING_PARTS',
    'NOT_REPAIRABLE',
    'READY_TO_RETURN',
    'DONE'
  ) NOT NULL DEFAULT 'OPEN',
  `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
  `department` ENUM(
    'AUDIO',
    'VIDEO',
    'LIGHTING',
    'BACKLINE',
    'GIG_ESSENTIALS_POWER'
  ) NOT NULL DEFAULT 'GIG_ESSENTIALS_POWER',
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  `closed_at` TIMESTAMP NULL DEFAULT NULL,
  `archived_done` TINYINT(1) NOT NULL DEFAULT 0,
  `archived_done_at` DATETIME DEFAULT NULL,
  `archived_done_by_user_id` INT DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_tickets_org_status` (`organization_id`, `status`),
  KEY `idx_tickets_org_assigned` (`organization_id`, `assigned_to_user_id`),
  KEY `idx_tickets_org_updated` (`organization_id`, `updated_at`),
  KEY `idx_tickets_org_department_updated` (`organization_id`, `department`, `updated_at`),
  KEY `idx_tickets_org_priority_updated` (`organization_id`, `priority`, `updated_at`),
  KEY `idx_tickets_org_asset` (`organization_id`, `asset_id`),
  KEY `idx_tickets_org_location` (`organization_id`, `location_id`),
  KEY `idx_tickets_org_work_request` (`organization_id`, `work_request_id`),
  KEY `idx_tickets_org_pm_plan` (`organization_id`, `pm_plan_id`),
  KEY `idx_tickets_created_by` (`created_by_user_id`),
  KEY `idx_tickets_reported` (`reported_by_user_id`),
  KEY `idx_tickets_assigned` (`assigned_to_user_id`),
  KEY `idx_tickets_flex_out_by` (`flex_out_of_service_by_user_id`),
  KEY `idx_tickets_flex_removed_by` (`flex_removed_by_user_id`),
  KEY `idx_tickets_flex_returned_by` (`flex_returned_by_user_id`),
  KEY `idx_tickets_archived_done_by` (`archived_done_by_user_id`),
  KEY `idx_tickets_status_archdone` (`organization_id`, `status`, `archived_done`),
  CONSTRAINT `fk_tickets_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_tickets_created_by`
    FOREIGN KEY (`created_by_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_tickets_reported_by`
    FOREIGN KEY (`reported_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_assigned_to`
    FOREIGN KEY (`assigned_to_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_asset`
    FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_location`
    FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_pm_plan`
    FOREIGN KEY (`pm_plan_id`) REFERENCES `pm_plans` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_flex_out_by`
    FOREIGN KEY (`flex_out_of_service_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_flex_removed_by`
    FOREIGN KEY (`flex_removed_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_flex_returned_by`
    FOREIGN KEY (`flex_returned_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_tickets_archived_done_by`
    FOREIGN KEY (`archived_done_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `chk_tickets_status`
    CHECK (`status` IN ('OPEN', 'IN_PROGRESS', 'WAITING_PARTS', 'NOT_REPAIRABLE', 'READY_TO_RETURN', 'DONE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `work_requests` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `submitted_by_name` VARCHAR(160) NOT NULL,
  `submitted_by_email` VARCHAR(190) DEFAULT NULL,
  `source` ENUM('INTERNAL_USER', 'PORTAL', 'MANUAL') NOT NULL DEFAULT 'MANUAL',
  `title` VARCHAR(180) NOT NULL,
  `description` TEXT NOT NULL,
  `location_id` INT DEFAULT NULL,
  `asset_id` INT DEFAULT NULL,
  `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
  `status` ENUM('NEW', 'APPROVED', 'DECLINED', 'CONVERTED') NOT NULL DEFAULT 'NEW',
  `admin_notes` TEXT DEFAULT NULL,
  `converted_ticket_id` INT DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_work_requests_org_status` (`organization_id`, `status`),
  KEY `idx_work_requests_org_asset` (`organization_id`, `asset_id`),
  KEY `idx_work_requests_org_location` (`organization_id`, `location_id`),
  KEY `idx_work_requests_org_created` (`organization_id`, `created_at`),
  CONSTRAINT `fk_work_requests_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_work_requests_location`
    FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_work_requests_asset`
    FOREIGN KEY (`asset_id`) REFERENCES `assets` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_work_requests_converted_ticket`
    FOREIGN KEY (`converted_ticket_id`) REFERENCES `tickets` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `ticket_notes` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `ticket_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `note` TEXT NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ticket_notes` (`ticket_id`, `created_at`),
  KEY `idx_ticket_notes_org` (`organization_id`),
  KEY `idx_ticket_notes_user` (`user_id`),
  CONSTRAINT `fk_ticket_notes_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_ticket_notes_ticket`
    FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_ticket_notes_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `ticket_parts` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `ticket_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `part_id` INT DEFAULT NULL,
  `part_name` VARCHAR(180) NOT NULL,
  `qty` DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  `unit_cost` DECIMAL(10,2) DEFAULT NULL,
  `vendor` VARCHAR(180) DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ticket_parts` (`ticket_id`, `created_at`),
  KEY `idx_ticket_parts_org` (`organization_id`),
  KEY `idx_ticket_parts_user` (`user_id`),
  KEY `idx_ticket_parts_org_part` (`organization_id`, `part_id`),
  CONSTRAINT `fk_ticket_parts_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_ticket_parts_ticket`
    FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_ticket_parts_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `fk_ticket_parts_part`
    FOREIGN KEY (`part_id`) REFERENCES `parts_catalog` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `chk_ticket_parts_qty`
    CHECK (`qty` > 0),
  CONSTRAINT `chk_ticket_parts_unit_cost`
    CHECK (`unit_cost` IS NULL OR `unit_cost` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `ticket_attachments` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `ticket_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `original_name` VARCHAR(255) NOT NULL,
  `stored_name` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(120) NOT NULL,
  `size_bytes` INT NOT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_ticket_attachments_org_stored_name` (`organization_id`, `stored_name`),
  KEY `idx_ticket_attachments` (`ticket_id`, `created_at`),
  KEY `idx_ticket_attachments_org` (`organization_id`),
  KEY `idx_ticket_attachments_user` (`user_id`),
  CONSTRAINT `fk_ticket_attachments_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_ticket_attachments_ticket`
    FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_ticket_attachments_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `ticket_activity` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `ticket_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `action` VARCHAR(80) NOT NULL,
  `details` VARCHAR(255) DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ticket_activity` (`ticket_id`, `created_at`),
  KEY `idx_ticket_activity_org` (`organization_id`),
  KEY `idx_ticket_activity_user` (`user_id`),
  CONSTRAINT `fk_ticket_activity_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_ticket_activity_ticket`
    FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_ticket_activity_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `inventory_transactions` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `part_id` INT NOT NULL,
  `transaction_type` ENUM(
    'ADJUSTMENT',
    'RECEIPT',
    'TICKET_USE',
    'PURCHASE_ORDER_RECEIPT'
  ) NOT NULL,
  `quantity_change` DECIMAL(10,2) NOT NULL,
  `unit_cost` DECIMAL(10,2) DEFAULT NULL,
  `notes` TEXT DEFAULT NULL,
  `reference_type` VARCHAR(60) DEFAULT NULL,
  `reference_id` INT DEFAULT NULL,
  `performed_by_user_id` INT DEFAULT NULL,
  `ticket_id` INT DEFAULT NULL,
  `purchase_order_id` INT DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_inventory_transactions_org_part` (`organization_id`, `part_id`, `created_at`),
  KEY `idx_inventory_transactions_org_type` (`organization_id`, `transaction_type`, `created_at`),
  KEY `idx_inventory_transactions_org_ticket` (`organization_id`, `ticket_id`),
  KEY `idx_inventory_transactions_org_purchase_order` (`organization_id`, `purchase_order_id`),
  CONSTRAINT `fk_inventory_transactions_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_inventory_transactions_part`
    FOREIGN KEY (`part_id`) REFERENCES `parts_catalog` (`id`),
  CONSTRAINT `fk_inventory_transactions_user`
    FOREIGN KEY (`performed_by_user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_inventory_transactions_ticket`
    FOREIGN KEY (`ticket_id`) REFERENCES `tickets` (`id`)
    ON DELETE SET NULL,
  CONSTRAINT `fk_inventory_transactions_purchase_order`
    FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `audit_logs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `organization_id` INT NOT NULL,
  `entity_type` VARCHAR(60) NOT NULL,
  `entity_id` INT DEFAULT NULL,
  `action` VARCHAR(80) NOT NULL,
  `summary` VARCHAR(255) NOT NULL,
  `details_json` JSON DEFAULT NULL,
  `user_id` INT DEFAULT NULL,
  `ip_address` VARCHAR(64) DEFAULT NULL,
  `created_at` TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_logs_org_entity` (`organization_id`, `entity_type`, `entity_id`, `created_at`),
  KEY `idx_audit_logs_org_created` (`organization_id`, `created_at`),
  KEY `idx_audit_logs_org_user` (`organization_id`, `user_id`),
  CONSTRAINT `fk_audit_logs_org`
    FOREIGN KEY (`organization_id`) REFERENCES `organizations` (`id`),
  CONSTRAINT `fk_audit_logs_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE `tickets`
  ADD CONSTRAINT `fk_tickets_work_request`
    FOREIGN KEY (`work_request_id`) REFERENCES `work_requests` (`id`)
    ON DELETE SET NULL;

SET FOREIGN_KEY_CHECKS = 1;

-- Fresh database bootstrap:
-- 1. Run this schema.
-- 2. Run scripts/create_owner.js with OWNER_NAME, OWNER_EMAIL, OWNER_PASSWORD,
--    and optionally OWNER_ORG_NAME or ORG_ID.
