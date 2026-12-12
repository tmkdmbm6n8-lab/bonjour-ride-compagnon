-- OSM road geometry, ODbL attribution: © OpenStreetMap contributors.
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE TABLE IF NOT EXISTS public.sd_osm_roads (
  osm_id bigint PRIMARY KEY,
  tags jsonb NOT NULL,
  geom extensions.geometry(LineString,4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS sd_osm_roads_geom_idx ON public.sd_osm_roads USING gist(geom);
ALTER TABLE public.sd_osm_roads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sd_osm_roads FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.sd_speed_limit_tile(p_row integer,p_col integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, extensions AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('tags',r.tags,'geometry',(
 SELECT jsonb_agg(jsonb_build_object('lat',extensions.st_y(d.geom),'lon',extensions.st_x(d.geom)) ORDER BY d.path)
 FROM extensions.st_dumppoints(r.geom) d
 ))),'[]'::jsonb)
 FROM public.sd_osm_roads r
 WHERE p_row BETWEEN -7200 AND 7199 AND p_col BETWEEN -14400 AND 14399
 AND extensions.st_intersects(r.geom,extensions.st_makeenvelope(p_col/80.0-.001,p_row/80.0-.001,(p_col+1)/80.0+.001,(p_row+1)/80.0+.001,4326));
$$;
REVOKE ALL ON FUNCTION public.sd_speed_limit_tile(integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sd_speed_limit_tile(integer,integer) TO authenticated;
