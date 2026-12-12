"""Import a Geofabrik OSM PBF into Supabase. pip install osmium 'psycopg[binary]'."""
import os
import sys
import osmium
import psycopg
from psycopg.types.json import Jsonb

ROADS = set("motorway trunk primary secondary tertiary unclassified residential living_street service motorway_link trunk_link primary_link secondary_link tertiary_link".split())

class Importer(osmium.SimpleHandler):
    def __init__(self, cursor):
        super().__init__()
        self.cursor = cursor
        self.rows = []
        self.factory = osmium.geom.WKTFactory()
    def way(self, way):
        if way.tags.get("highway") not in ROADS:
            return
        try:
            geometry = self.factory.create_linestring(way)
        except (osmium.InvalidLocationError, RuntimeError):
            return
        tags = {t.k: t.v for t in way.tags if t.k in ("highway", "oneway") or t.k.startswith("maxspeed")}
        self.rows.append((way.id, Jsonb(tags), geometry))
        if len(self.rows) >= 1000:
            self.flush()
    def flush(self):
        if not self.rows:
            return
        self.cursor.executemany("INSERT INTO public.sd_osm_roads(osm_id,tags,geom) VALUES (%s,%s,extensions.st_geomfromtext(%s,4326)) ON CONFLICT(osm_id) DO UPDATE SET tags=excluded.tags,geom=excluded.geom", self.rows)
        self.rows.clear()

if __name__ == "__main__":
    with psycopg.connect(os.environ["DATABASE_URL"]) as connection:
        with connection.cursor() as cursor:
            importer = Importer(cursor)
            importer.apply_file(sys.argv[1], locations=True)
            importer.flush()
    print("Import committed. © OpenStreetMap contributors (ODbL).")
