CREATE TABLE whatsapp_menus (
  tenant_id TEXT PRIMARY KEY NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  greeting TEXT NOT NULL,
  options_json TEXT NOT NULL
);

ALTER TABLE messages ADD COLUMN whatsapp_menu_options TEXT;
ALTER TABLE conversations ADD COLUMN whatsapp_menu_selected INTEGER NOT NULL DEFAULT 0;
