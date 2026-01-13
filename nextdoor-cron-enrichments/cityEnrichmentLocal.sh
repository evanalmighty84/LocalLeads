#!/bin/bash
set -euo pipefail

DB_URL="postgresql://u33njb102j0u34:p5b557ec255a19888a4da1ae53d1408d0167f02c01e289c9f74f54af2515419e8@cd27da2sn4hj7h.cluster-czrs8kj4isg7.us-east-1.rds.amazonaws.com:5432/d65u30168cmrfd?sslmode=require"

echo "🏗️  Rebuilding enrich_city_assignments() with full neighborhoods…"

psql "$DB_URL" <<'SQL'
CREATE OR REPLACE FUNCTION enrich_city_assignments()
RETURNS TABLE (recent_rows integer, changed_rows integer)
AS $$
BEGIN
  -- 1) count the window
  SELECT COUNT(*) INTO recent_rows
  FROM nextdoor_messages
  WHERE timestamp > NOW() - INTERVAL '7 days';

  -- 2) compute intended city per row (A–Z TX + CA patches)
  WITH new_values AS (
    SELECT
      id,
      CASE
        -------------------------------------------------------------------
        -- A
        -------------------------------------------------------------------
        WHEN location ILIKE '%Abbey Crossing%' THEN 'Princeton'
        WHEN location ILIKE '%Adair%' THEN 'Richardson'
        WHEN location ILIKE '%Allen%' THEN 'Allen'
        WHEN location ILIKE '%Alma%' THEN 'Allen'
        WHEN location ILIKE '%Anna%' THEN 'Anna'
        WHEN location ILIKE '%Arbor Creek%' THEN 'Carrollton'
        WHEN location ILIKE '%Arbor Lakes%' THEN 'Allen'
        WHEN location ILIKE '%Arlington%' THEN 'Arlington'
        WHEN location ILIKE '%Aspendale%' THEN 'Richardson'
        WHEN location ILIKE '%Aubrey%' THEN 'Aubrey'
        WHEN location ILIKE '%Auburn Hills%' THEN 'McKinney'
        WHEN location ILIKE '%Austin Ranch%' THEN 'The Colony'
        WHEN location ILIKE '%Avalon in Wylie%' THEN 'Wylie'
        WHEN location ILIKE '%Avondale%' THEN 'Carrollton'

        -------------------------------------------------------------------
        -- B
        -------------------------------------------------------------------
        WHEN location ILIKE '%Biltmore%' THEN 'The Colony'
        WHEN location ILIKE '%Birmingham%' THEN 'Wylie'
        WHEN location ILIKE '%Blue Ridge%' THEN 'Blue Ridge'
        WHEN location ILIKE '%Bozman Farms%' THEN 'Wylie'
        WHEN location ILIKE '%Braves%' THEN 'Frisco'
        WHEN location ILIKE '%Bridgewater%' THEN 'Princeton'
        WHEN location ILIKE '%Brookview%' THEN 'Wylie'
        WHEN location ILIKE '%Buckingham%' THEN 'Richardson'

        -------------------------------------------------------------------
        -- C
        -------------------------------------------------------------------
        WHEN location ILIKE '%Castle Hills%' THEN 'The Colony'
        WHEN location ILIKE '%Carillon Hills%' THEN 'Plano'
        WHEN location ILIKE '%Carrollton%' THEN 'Carrollton'
        WHEN location ILIKE '%Casa View%' THEN 'Dallas'
        WHEN location ILIKE '%Celina%' THEN 'Celina'
        WHEN location ILIKE '%Centennial%' THEN 'Frisco'
        WHEN location ILIKE '%Chase Oaks%' THEN 'Plano'
        WHEN location ILIKE '%Chapel Hill%' THEN 'McKinney'
        WHEN location ILIKE '%Christie Ranch%' THEN 'Frisco'
        WHEN location ILIKE '%Cimarron%' THEN 'Wylie'
        WHEN location ILIKE '%Clearview%' THEN 'Princeton'
        WHEN location ILIKE '%Claremont%' THEN 'Dallas'
        WHEN location ILIKE '%Coomer Creek%' THEN 'Garland'
        WHEN location ILIKE '%Craig Ranch%' THEN 'McKinney'
        WHEN location ILIKE '%Creek Hollow%' THEN 'Wylie'
        WHEN location ILIKE '%Creekside Estates%' THEN 'Wylie'
        WHEN location ILIKE '%Cross Creek%' THEN 'Plano'
        WHEN location ILIKE '%Crossroads%' THEN 'Crossroads'
        WHEN location ILIKE '%Cypress Bend%' THEN 'Allen'

        -------------------------------------------------------------------
        -- D & E
        -------------------------------------------------------------------
        WHEN location ILIKE '%Deerfield%' THEN 'Plano'
        WHEN location ILIKE '%Denton%' THEN 'Denton'
        WHEN location ILIKE '%Dominion of Pleasant Valley%' THEN 'Wylie'
        WHEN location ILIKE '%East Princeton%' THEN 'Princeton'
        WHEN location ILIKE '%Eldorado Heights%' THEN 'McKinney'
        WHEN location ILIKE '%Eldorado Estates%' THEN 'McKinney'
        WHEN location ILIKE '%Eldorado%' THEN 'McKinney'
        WHEN location ILIKE '%Estates of Forest Creek%' THEN 'Plano'
        WHEN location ILIKE '%Estates West%' THEN 'Plano'
        WHEN location ILIKE '%Euless%' THEN 'Euless'
        WHEN location ILIKE '%Fairview Farms%' THEN 'Fairview'
        WHEN location ILIKE '%Fairview Village%' THEN 'Fairview'
        WHEN location ILIKE '%Fairview%' THEN 'Fairview'

        -------------------------------------------------------------------
        -- F
        -------------------------------------------------------------------
        WHEN location ILIKE '%Falcon Creek%' THEN 'Frisco'
        WHEN location ILIKE '%Firewheel%' THEN 'Garland'
        WHEN location ILIKE '%Flower Mound%' THEN 'Flower Mound'
        WHEN location ILIKE '%Forest Creek%' THEN 'Plano'
        WHEN location ILIKE '%Forney%' THEN 'Forney'
        WHEN location ILIKE '%Fort Worth%' THEN 'Fort Worth'
        WHEN location ILIKE '%Frisco Heights%' THEN 'Frisco'
        WHEN location ILIKE '%Frisco Lakes%' THEN 'Frisco'
        WHEN location ILIKE '%Frisco Ranch%' THEN 'Frisco'
        WHEN location ILIKE '%Frisco, TX%' THEN 'Frisco'

        -------------------------------------------------------------------
        -- G
        -------------------------------------------------------------------
        WHEN location ILIKE '%Galleria%' THEN 'Dallas'
        WHEN location ILIKE '%Garland%' THEN 'Garland'
        WHEN location ILIKE '%Gentle Creek%' THEN 'Prosper'
        WHEN location ILIKE '%Glenbrook%' THEN 'Richardson'
        WHEN location ILIKE '%Glendover Park%' THEN 'Allen'
        WHEN location ILIKE '%Golden Meadows%' THEN 'Garland'
        WHEN location ILIKE '%Grand Estates of Eldorado%' THEN 'McKinney'
        WHEN location ILIKE '%Grand Heritage%' THEN 'Lavon'
        WHEN location ILIKE '%Grand Prairie%' THEN 'Grand Prairie'
        WHEN location ILIKE '%Grayhawk%' THEN 'Frisco'
        WHEN location ILIKE '%Greenwood Hills%' THEN 'Richardson'
        WHEN location ILIKE '%Hackberry Ridge%' THEN 'Frisco'
        WHEN location ILIKE '%Hamilton Park%' THEN 'Dallas'
        WHEN location ILIKE '%Harrington Homeplace%' THEN 'The Colony'
        WHEN location ILIKE '%Heather Ridge%' THEN 'Allen'
        WHEN location ILIKE '%Heatherwood%' THEN 'McKinney'
        WHEN location ILIKE '%Heath%' THEN 'Heath'
        WHEN location ILIKE '%Heights At Westridge%' THEN 'McKinney'
        WHEN location ILIKE '%Heights Park%' THEN 'Richardson'
        WHEN location ILIKE '%Heritage Bend%' THEN 'Allen'
        WHEN location ILIKE '%Heritage Lakes%' THEN 'Frisco'
        WHEN location ILIKE '%Hickory Hills%' THEN 'Frisco'
        WHEN location ILIKE '%Hidden Creek%' THEN 'Allen'
        WHEN location ILIKE '%High Country%' THEN 'Carrollton'
        WHEN location ILIKE '%Highland Park%' THEN 'Dallas'
        WHEN location ILIKE '%Hillcrest Estates%' THEN 'Frisco'
        WHEN location ILIKE '%Hillridge%' THEN 'Garland'
        WHEN location ILIKE '%Historic District%' THEN 'McKinney'
        WHEN location ILIKE '%Holiday Park%' THEN 'Richardson'
        WHEN location ILIKE '%Homestead%' THEN 'Allen'
        WHEN location ILIKE '%Hudson Crossing%' THEN 'McKinney'
        WHEN location ILIKE '%Hunters Creek%' THEN 'Frisco'
        WHEN location ILIKE '%Hunters Glen%' THEN 'Plano'
        WHEN location ILIKE '%Hunters Ridge%' THEN 'Allen'

        -------------------------------------------------------------------
        -- I – L
        -------------------------------------------------------------------
        WHEN location ILIKE '%Independence Square%' THEN 'Plano'
        WHEN location ILIKE '%Inspiration%' THEN 'Wylie'
        WHEN location ILIKE '%Irving%' THEN 'Irving'
        WHEN location ILIKE '%Jackson Hills%' THEN 'Allen'
        WHEN location ILIKE '%Justin%' THEN 'Justin'
        WHEN location ILIKE '%Keller%' THEN 'Keller'
        WHEN location ILIKE '%Kings Ridge%' THEN 'Plano'
        WHEN location ILIKE '%Lake Bend%' THEN 'Plano'
        WHEN location ILIKE '%Lake Forest%' THEN 'McKinney'
        WHEN location ILIKE '%Lake Highlands%' THEN 'Dallas'
        WHEN location ILIKE '%Lakewood%' THEN 'Dallas'
        WHEN location ILIKE '%Lancaster%' THEN 'Lancaster'
        WHEN location ILIKE '%Lavon%' THEN 'Lavon'
        WHEN location ILIKE '%Legacy Hills%' THEN 'Celina'
        WHEN location ILIKE '%Legends Of Mckinney%' THEN 'McKinney'
        WHEN location ILIKE '%Lewisville%' THEN 'Lewisville'
        WHEN location ILIKE '%Liberty%' THEN 'Melissa'
        WHEN location ILIKE '%Lina Street Village%' THEN 'Frisco'
        WHEN location ILIKE '%Little Elm%' THEN 'Little Elm'
        WHEN location ILIKE '%Lone Star Ranch%' THEN 'Frisco'
        WHEN location ILIKE '%Lost Creek Ranch%' THEN 'Allen'
        WHEN location ILIKE '%Lucas%' THEN 'Lucas'

        -------------------------------------------------------------------
        -- M – R
        -------------------------------------------------------------------
        WHEN location ILIKE '%Mallard Lakes%' THEN 'McKinney'
        WHEN location ILIKE '%Marina Vista%' THEN 'Frisco'
        WHEN location ILIKE '%Maxwell Creek%' THEN 'Murphy'
        WHEN location ILIKE '%McCreary%' THEN 'Wylie'
        WHEN location ILIKE '%McKinney%' THEN 'McKinney'
        WHEN location ILIKE '%Melissa%' THEN 'Melissa'
        WHEN location ILIKE '%Merriman Park%' THEN 'Dallas'
        WHEN location ILIKE '%Mesquite%' THEN 'Mesquite'
        WHEN location ILIKE '%Montgomery Farm%' THEN 'Allen'
        WHEN location ILIKE '%Moss Ridge%' THEN 'McKinney'
        WHEN location ILIKE '%Murphy%' THEN 'Murphy'
        WHEN location ILIKE '%Mustang Lakes%' THEN 'Celina'
        WHEN location ILIKE '%New Hope%' THEN 'McKinney'
        WHEN location ILIKE '%Newport Harbor%' THEN 'The Colony'
        WHEN location ILIKE '%North Creek%' THEN 'Melissa'
        WHEN location ILIKE '%Northwood Hills%' THEN 'Dallas'
        WHEN location ILIKE '%Oak Point%' THEN 'Little Elm'
        WHEN location ILIKE '%Oak Ridge%' THEN 'Garland'
        WHEN location ILIKE '%Parker Road%' THEN 'Plano'
        WHEN location ILIKE '%Parkside%' THEN 'Allen'
        WHEN location ILIKE '%Phillips Creek%' THEN 'Frisco'
        WHEN location ILIKE '%Plantation Resort%' THEN 'Frisco'
        WHEN location ILIKE '%Preston Meadow%' THEN 'Plano'
        WHEN location ILIKE '%Prestonwood%' THEN 'Dallas'
        WHEN location ILIKE '%Princeton%' THEN 'Princeton'
        WHEN location ILIKE '%Prosper%' THEN 'Prosper'
        WHEN location ILIKE '%Providence Village%' THEN 'Providence Village'
        WHEN location ILIKE '%Quail Creek%' THEN 'Plano'
        WHEN location ILIKE '%Richardson%' THEN 'Richardson'
        WHEN location ILIKE '%Richwoods%' THEN 'Frisco'
        WHEN location ILIKE '%Ridgeview%' THEN 'Plano'
        WHEN location ILIKE '%River Oaks%' THEN 'Flower Mound'
        WHEN location ILIKE '%Roanoke%' THEN 'Roanoke'
        WHEN location ILIKE '%Rockwall%' THEN 'Rockwall'

        -------------------------------------------------------------------
        -- S – Z
        -------------------------------------------------------------------
        WHEN location ILIKE '%Sachse%' THEN 'Sachse'
        WHEN location ILIKE '%Saddlebrook%' THEN 'Frisco'
        WHEN location ILIKE '%Saginaw%' THEN 'Saginaw'
        WHEN location ILIKE '%Savannah%' THEN 'Aubrey'
        WHEN location ILIKE '%Seis Lagos%' THEN 'Lucas'
        WHEN location ILIKE '%Sequoia Bluffs%' THEN 'Frisco'
        WHEN location ILIKE '%Shadow Glen%' THEN 'Garland'
        WHEN location ILIKE '%Shaddock Creek%' THEN 'Frisco'
        WHEN location ILIKE '%Sherrill Park%' THEN 'Richardson'
        WHEN location ILIKE '%Shiloh%' THEN 'Garland'
        WHEN location ILIKE '%Silhouette%' THEN 'Wylie'
        WHEN location ILIKE '%Skyline%' THEN 'Dallas'
        WHEN location ILIKE '%Southfork%' THEN 'Parker'
        WHEN location ILIKE '%Spring Park%' THEN 'Garland'
        WHEN location ILIKE '%Spring Ridge%' THEN 'Plano'
        WHEN location ILIKE '%Starcreek%' THEN 'Allen'
        WHEN location ILIKE '%Starwood%' THEN 'Frisco'
        WHEN location ILIKE '%Stewart Peninsula%' THEN 'The Colony'
        WHEN location ILIKE '%Stonebriar%' THEN 'Frisco'
        WHEN location ILIKE '%Stonebridge Ranch%' THEN 'McKinney'
        WHEN location ILIKE '%Stoney Hollow%' THEN 'Plano'
        WHEN location ILIKE '%Suncreek%' THEN 'Allen'
        WHEN location ILIKE '%Sunset Pointe%' THEN 'Little Elm'
        WHEN location ILIKE '%Tanglewood%' THEN 'McKinney'
        WHEN location ILIKE '%Ten Oaks%' THEN 'Allen'
        WHEN location ILIKE '%The Colony%' THEN 'The Colony'
        WHEN location ILIKE '%The Fairways%' THEN 'Frisco'
        WHEN location ILIKE '%The Legends%' THEN 'The Colony'
        WHEN location ILIKE '%The Meadows%' THEN 'Frisco'
        WHEN location ILIKE '%The Trails%' THEN 'Frisco'
        WHEN location ILIKE '%The Villages%' THEN 'Allen'
        WHEN location ILIKE '%Timber Creek%' THEN 'Plano'
        WHEN location ILIKE '%Timberglen%' THEN 'Dallas'
        WHEN location ILIKE '%Town North%' THEN 'Garland'
        WHEN location ILIKE '%Travis College Hill%' THEN 'McKinney'
        WHEN location ILIKE '%Trinity Falls%' THEN 'McKinney'
        WHEN location ILIKE '%Turnbridge Manor%' THEN 'Frisco'
        WHEN location ILIKE '%Twin Creeks%' THEN 'Allen'
        WHEN location ILIKE '%Valley Creek%' THEN 'Garland'
        WHEN location ILIKE '%Van Alstyne%' THEN 'Van Alstyne'
        WHEN location ILIKE '%Village at Twin Creeks%' THEN 'Allen'
        WHEN location ILIKE '%Village Creek%' THEN 'Plano'
        WHEN location ILIKE '%Villages at Willow Bay%' THEN 'Frisco'
        WHEN location ILIKE '%Villages of Preston Meadow%' THEN 'Plano'
        WHEN location ILIKE '%Villas at Preston Creek%' THEN 'Plano'
        WHEN location ILIKE '%Virginia Hills%' THEN 'McKinney'
        WHEN location ILIKE '%Vista Oaks%' THEN 'McKinney'
        WHEN location ILIKE '%Vista of Eldorado%' THEN 'McKinney'
        WHEN location ILIKE '%Walnut Creek%' THEN 'Garland'
        WHEN location ILIKE '%Waterford Parks%' THEN 'Allen'
        WHEN location ILIKE '%Waterford%' THEN 'Allen'
        WHEN location ILIKE '%Waterstone%' THEN 'Frisco'
        WHEN location ILIKE '%Waterview%' THEN 'Rowlett'
        WHEN location ILIKE '%Watters Crossing%' THEN 'Allen'
        WHEN location ILIKE '%Waxahachie%' THEN 'Waxahachie'
        WHEN location ILIKE '%Wellington%' THEN 'Plano'
        WHEN location ILIKE '%West Allen%' THEN 'Allen'
        WHEN location ILIKE '%Westfalls Village%' THEN 'Frisco'
        WHEN location ILIKE '%West Plano%' THEN 'Plano'
        WHEN location ILIKE '%Whiffletree%' THEN 'Plano'
        WHEN location ILIKE '%White Rock%' THEN 'Dallas'
        WHEN location ILIKE '%Windsong Ranch%' THEN 'Prosper'
        WHEN location ILIKE '%Windsor Place%' THEN 'Plano'
        WHEN location ILIKE '%Winding Creek%' THEN 'McKinney'
        WHEN location ILIKE '%Woodbridge%' THEN 'Wylie'
        WHEN location ILIKE '%Woodcreek%' THEN 'Fate'
        WHEN location ILIKE '%Woodlands%' THEN 'Allen'
        WHEN location ILIKE '%Wylie%' THEN 'Wylie'
        WHEN location ILIKE '%Wynngate%' THEN 'McKinney'
        WHEN location ILIKE '%Yale Park%' THEN 'Richardson'

        -------------------------------------------------------------------
        -- California: typo + area mapping (Riverside / Redlands / Loma Linda)
        -------------------------------------------------------------------

        WHEN location ILIKE '%Cherry Valley%' THEN 'Cherry Valley'
        WHEN location ILIKE '%Singleton Road%' THEN 'Yucaipa'
        WHEN location ILIKE '%Chapman Heights%' THEN 'Yucaipa'
        WHEN location ILIKE '%Whisper Ridge%' OR location ILIKE '%Parkview%' THEN 'Yucaipa'
        WHEN location ILIKE '%North End%' OR location ILIKE '%Crafton%' THEN 'Yucaipa'
        WHEN location ILIKE '%Fairway Canyon%' THEN 'Beaumont'
        WHEN location ILIKE '%Oak View%' THEN 'Calimesa'

        -- Riverside core areas
        WHEN (city ILIKE 'Riverside' OR location ILIKE '%Riverside%') AND (
             location ILIKE '%Wood Streets%' OR location ILIKE '%Magnolia Center%' OR
             location ILIKE '%La Sierra%' OR location ILIKE '%Arlanza%' OR
             location ILIKE '%South Park%' OR location ILIKE '%Victoria Grove%' OR
             location ILIKE '%Orchard%') THEN 'Riverside'
        WHEN (city ILIKE 'Riverside' OR location ILIKE '%Riverside%') AND location ILIKE '%North Grand Terrace%' THEN 'Grand Terrace'
        WHEN (city ILIKE 'Riverside' OR location ILIKE '%Riverside%') AND location ILIKE '%North Mead Valley%' THEN 'Mead Valley'
        WHEN (city ILIKE 'Riverside' OR location ILIKE '%Riverside%') AND (location ILIKE '%Fieldcrest%' OR location ILIKE '%Moreno Valley%') THEN 'Moreno Valley'
        WHEN (city ILIKE 'Riverside' OR location ILIKE '%Riverside%') AND location ILIKE '%Colton%' THEN 'Colton'
        WHEN (city ILIKE 'Riverside' OR location ILIKE '%Riverside%') AND (location ILIKE '%Limonite%' OR location ILIKE '%Mission%') THEN 'Jurupa Valley'

        -- Redlands / Highland / San Bernardino
        WHEN (city ILIKE 'Redlands' OR location ILIKE '%Redlands%') AND (
             location ILIKE '%South Redlands%' OR location ILIKE '%East Redlands%' OR
             location ILIKE '%Olive Ave%' OR location ILIKE '%W San Bernardino Ave%' OR
             location ILIKE '%Citrus%' OR location ILIKE '%Chapman Heights%') THEN 'Redlands'
        WHEN (city ILIKE 'Redlands' OR location ILIKE '%Redlands%') AND (
             location ILIKE '%Citrus-Highland%' OR location ILIKE '%Highland%') THEN 'Highland'
        WHEN (city ILIKE 'Redlands' OR location ILIKE '%Redlands%') AND (
             location ILIKE '%Arrowhead%' OR description ILIKE '%San Bernardino%') THEN 'San Bernardino'

        -- Loma Linda region
        WHEN (city ILIKE 'Loma Linda' OR location ILIKE '%Loma Linda%') AND (
             location ILIKE '%University%' OR location ILIKE '%University West%' OR
             location ILIKE '%South of 10%' OR location ILIKE '%Panorama Point%' OR
             location ILIKE '%Cloverdale%') THEN 'Loma Linda'
        WHEN (city ILIKE 'Loma Linda' OR location ILIKE '%Loma Linda%') AND (
             location ILIKE '%Highland%' OR location ILIKE '%South of Highland%' OR
             location ILIKE '%Highland-Waterman-Baseline%' OR location ILIKE '%Del Rosa%' OR
             location ILIKE '%Sterling%' OR location ILIKE '%Mountain Shadows%' OR
             location ILIKE '%Highland Groves%') THEN 'Highland'
        WHEN (city ILIKE 'Loma Linda' OR location ILIKE '%Loma Linda%') AND (
             location ILIKE '%SBHS%' OR location ILIKE '%South West Barton%' OR
             description ILIKE '%San Bernardino%') THEN 'San Bernardino'
        WHEN (city ILIKE 'Loma Linda' OR location ILIKE '%Loma Linda%') AND location ILIKE '%North Grand Terrace%' THEN 'Grand Terrace'
        WHEN (city ILIKE 'Loma Linda' OR location ILIKE '%Loma Linda%') AND (
             location ILIKE '%Sunnymead Ranch%' OR location ILIKE '%Sunnymead Ranch Lake Club%') THEN 'Moreno Valley'

        ELSE city
      END AS new_city
    FROM nextdoor_messages
    WHERE timestamp > NOW() - INTERVAL '7 days'
  )

  -- 3) update only changed rows
  UPDATE nextdoor_messages n
  SET city = nv.new_city
  FROM new_values nv
  WHERE n.id = nv.id
    AND n.city IS DISTINCT FROM nv.new_city;

  GET DIAGNOSTICS changed_rows = ROW_COUNT;

  RAISE NOTICE '🏙️ City enrichment complete. Recent: %, Changed: %', recent_rows, changed_rows;
  RETURN QUERY SELECT recent_rows, changed_rows;
END;
$$ LANGUAGE plpgsql;
SQL

echo "🚀 Running enrich_city_assignments()…"
psql "$DB_URL" -c "SELECT * FROM enrich_city_assignments();"
