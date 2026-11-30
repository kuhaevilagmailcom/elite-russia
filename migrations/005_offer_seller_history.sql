BEGIN;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS seller TEXT NOT NULL DEFAULT '';
UPDATE offers SET seller=(SELECT owner FROM gifts WHERE gifts.id=offers.gift) WHERE seller='';
COMMIT;
