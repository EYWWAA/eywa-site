-- Stock et achats par événement (mémo « STOCK ET ACHATS » du 01/12/2026).
-- Une fiche par article ; dose = quantité par boisson qui en contient, part = % des boissons qui en contiennent.
-- Café, laits, glaçons, gobelets : la dose est un rendement sur toutes les boissons (part 100 %), comme dans le calculateur de service.
CREATE TABLE IF NOT EXISTS eywa_crm_stock_items (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, unit TEXT NOT NULL CHECK(unit IN ('g','ml','piece')),
 stock REAL NOT NULL DEFAULT 0 CHECK(stock>=0), dose REAL NOT NULL DEFAULT 0 CHECK(dose>=0),
 share_percent REAL NOT NULL DEFAULT 100 CHECK(share_percent BETWEEN 0 AND 100),
 pack_size REAL CHECK(pack_size IS NULL OR pack_size>0), pack_price_cents INTEGER CHECK(pack_price_cents IS NULL OR pack_price_cents>=0),
 supplier TEXT NOT NULL DEFAULT '', threshold REAL NOT NULL DEFAULT 0 CHECK(threshold>=0), notes TEXT NOT NULL DEFAULT '',
 active INTEGER NOT NULL DEFAULT 1, position INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0
);
-- Ce qui est propre à chaque événement : boissons prévues (si différent du calcul), courses faites, essence, inventaire de fin.
CREATE TABLE IF NOT EXISTS eywa_crm_event_stock (
 event_id TEXT PRIMARY KEY REFERENCES eywa_crm_events(id), drinks INTEGER CHECK(drinks IS NULL OR drinks>=0),
 fuel_cents INTEGER CHECK(fuel_cents IS NULL OR fuel_cents>=0), spent_cents INTEGER NOT NULL DEFAULT 0 CHECK(spent_cents>=0),
 bought_json TEXT NOT NULL DEFAULT '{}', bought_at INTEGER, counts_json TEXT NOT NULL DEFAULT '{}', closed_at INTEGER, updated_at INTEGER NOT NULL DEFAULT 0
);
-- Stock du 01/12/2026. Doses, conditionnements et fournisseurs sont des valeurs de départ à ajuster ; aucun prix n'est inventé.
INSERT OR IGNORE INTO eywa_crm_stock_items(id,name,unit,stock,dose,share_percent,pack_size,supplier,threshold,notes,position) VALUES
('cafe-grains','Café en grains','g',0,18,100,1000,'Cafés Océ',1000,'18 g par boisson (double espresso).',1),
('lait-vache','Lait entier','ml',0,95,100,1000,'Metro',2000,'1 L pour environ 10,5 boissons, tout le menu compris (cafés noirs et laits végétaux inclus).',2),
('lait-avoine','Lait d’avoine','ml',0,75,100,1000,'Metro',1000,'1 L pour environ 13,5 boissons : reprend aussi la part du lait d’amande (Eywa n’en sert pas).',3),
('glacons','Glaçons pour boissons','g',0,30,100,2000,'',0,'Environ 1 kg pour 33 boissons. La glace de la glacière n’est pas comptée.',10),
('gobelets','Gobelets','piece',500,1,100,50,'',100,'Environ 500 au 01/12, à recompter.',4),
('couvercles','Couvercles','piece',500,1,100,50,'',100,'Environ 500 au 01/12, à recompter.',5),
('sirop-vanille','Sirop vanille','ml',1000,15,10,1000,'Metro',250,'Environ 1 L au 01/12.',6),
('sirop-caramel','Sirop caramel','ml',1000,15,10,1000,'Metro',250,'Environ 1 L au 01/12.',7),
('sirop-noisette','Sirop noisette','ml',0,15,10,1000,'Metro',250,'L’ancien n’est pas bon : à remplacer.',8),
('chocolat','Chocolat en poudre','g',0,25,10,1000,'Metro',250,'Stock non noté le 01/12 : à vérifier.',9);
