// nextdoor-cron-enrichments/cityEnrichmentCron.js
require("dotenv").config();
const { Pool } = require("pg");

// ✅ Initialize the database pool FIRST
const pool = new Pool({
    user: process.env.DB_USER || "u33njb102j0u34",
    host: process.env.DB_HOST || "cd27da2sn4hj7h.cluster-czrs8kj4isg7.us-east-1.rds.amazonaws.com",
    database: process.env.DB_NAME || "d65u30168cmrfd",
    password: process.env.DB_PASSWORD || "p5b557ec255a19888a4da1ae53d1408d0167f02c01e289c9f74f54af2515419e8",
    port: process.env.DB_PORT || 5432,
    ssl: { rejectUnauthorized: false },
});

const cityMappings = [
    // A
    { keyword: "Abbey Crossing", city: "Princeton" },
    { keyword: "Adair", city: "Richardson" },
    { keyword: "Allen", city: "Allen" },
    { keyword: "Alma", city: "Allen" },
    { keyword: "Anna", city: "Anna" },
    { keyword: "Arbor Creek", city: "Carrollton" },
    { keyword: "Arbor Lakes", city: "Allen" },
    { keyword: "Arlington", city: "Arlington" },
    { keyword: "Aspendale", city: "Richardson" },
    { keyword: "Aubrey", city: "Aubrey" },
    { keyword: "Auburn Hills", city: "McKinney" },
    { keyword: "Austin Ranch", city: "The Colony" },
    { keyword: "Avalon in Wylie", city: "Wylie" },
    { keyword: "Avondale", city: "Carrollton" },

    // B
    { keyword: "Biltmore", city: "The Colony" },
    { keyword: "Birmingham", city: "Wylie" },
    { keyword: "Blue Ridge", city: "Blue Ridge" },
    { keyword: "Bozman Farms", city: "Wylie" },
    { keyword: "Braves", city: "Frisco" },
    { keyword: "Bridgewater", city: "Princeton" },
    { keyword: "Brookview", city: "Wylie" },
    { keyword: "Buckingham", city: "Richardson" },

    // C
    { keyword: "Castle Hills", city: "The Colony" },
    { keyword: "Carillon Hills", city: "Plano" },
    { keyword: "Carrollton", city: "Carrollton" },
    { keyword: "Casa View", city: "Dallas" },
    { keyword: "Celina", city: "Celina" },
    { keyword: "Centennial", city: "Frisco" },
    { keyword: "Chase Oaks", city: "Plano" },
    { keyword: "Chapel Hill", city: "McKinney" },
    { keyword: "Christie Ranch", city: "Frisco" },
    { keyword: "Cimarron", city: "Wylie" },
    { keyword: "Clearview", city: "Princeton" },
    { keyword: "Claremont", city: "Dallas" },
    { keyword: "Coomer Creek", city: "Garland" },
    { keyword: "Craig Ranch", city: "McKinney" },
    { keyword: "Creek Hollow", city: "Wylie" },
    { keyword: "Creekside Estates", city: "Wylie" },
    { keyword: "Cross Creek", city: "Plano" },
    { keyword: "Crossroads", city: "Crossroads" },
    { keyword: "Cypress Bend", city: "Allen" },

    // D & E
    { keyword: "Deerfield", city: "Plano" },
    { keyword: "Denton", city: "Denton" },
    { keyword: "Dominion of Pleasant Valley", city: "Wylie" },
    { keyword: "East Princeton", city: "Princeton" },
    { keyword: "Eldorado Heights", city: "McKinney" },
    { keyword: "Eldorado Estates", city: "McKinney" },
    { keyword: "Eldorado", city: "McKinney" },
    { keyword: "Estates of Forest Creek", city: "Plano" },
    { keyword: "Estates West", city: "Plano" },
    { keyword: "Euless", city: "Euless" },
    { keyword: "Fairview Farms", city: "Fairview" },
    { keyword: "Fairview Village", city: "Fairview" },
    { keyword: "Fairview", city: "Fairview" },

    // F
    { keyword: "Falcon Creek", city: "Frisco" },
    { keyword: "Firewheel", city: "Garland" },
    { keyword: "Flower Mound", city: "Flower Mound" },
    { keyword: "Forest Creek", city: "Plano" },
    { keyword: "Forney", city: "Forney" },
    { keyword: "Fort Worth", city: "Fort Worth" },
    { keyword: "Frisco Heights", city: "Frisco" },
    { keyword: "Frisco Lakes", city: "Frisco" },
    { keyword: "Frisco Ranch", city: "Frisco" },
    { keyword: "Frisco, TX", city: "Frisco" },

    // G
    { keyword: "Galleria", city: "Dallas" },
    { keyword: "Garland", city: "Garland" },
    { keyword: "Gentle Creek", city: "Prosper" },
    { keyword: "Glenbrook", city: "Richardson" },
    { keyword: "Glendover Park", city: "Allen" },
    { keyword: "Golden Meadows", city: "Garland" },
    { keyword: "Grand Estates of Eldorado", city: "McKinney" },
    { keyword: "Grand Heritage", city: "Lavon" },
    { keyword: "Grand Prairie", city: "Grand Prairie" },
    { keyword: "Grayhawk", city: "Frisco" },
    { keyword: "Greenwood Hills", city: "Richardson" },
    { keyword: "Hackberry Ridge", city: "Frisco" },
    { keyword: "Hamilton Park", city: "Dallas" },
    { keyword: "Harrington Homeplace", city: "The Colony" },
    { keyword: "Heather Ridge", city: "Allen" },
    { keyword: "Heatherwood", city: "McKinney" },
    { keyword: "Heath", city: "Heath" },
    { keyword: "Heights At Westridge", city: "McKinney" },
    { keyword: "Heights Park", city: "Richardson" },
    { keyword: "Heritage Bend", city: "Allen" },
    { keyword: "Heritage Lakes", city: "Frisco" },
    { keyword: "Hickory Hills", city: "Frisco" },
    { keyword: "Hidden Creek", city: "Allen" },
    { keyword: "High Country", city: "Carrollton" },
    { keyword: "Highland Park", city: "Dallas" },
    { keyword: "Hillcrest Estates", city: "Frisco" },
    { keyword: "Hillridge", city: "Garland" },
    { keyword: "Historic District", city: "McKinney" },
    { keyword: "Holiday Park", city: "Richardson" },
    { keyword: "Homestead", city: "Allen" },
    { keyword: "Hudson Crossing", city: "McKinney" },
    { keyword: "Hunters Creek", city: "Frisco" },
    { keyword: "Hunters Glen", city: "Plano" },
    { keyword: "Hunters Ridge", city: "Allen" },

    // I–L
    { keyword: "Independence Square", city: "Plano" },
    { keyword: "Inspiration", city: "Wylie" },
    { keyword: "Irving", city: "Irving" },
    { keyword: "Jackson Hills", city: "Allen" },
    { keyword: "Justin", city: "Justin" },
    { keyword: "Keller", city: "Keller" },
    { keyword: "Kings Ridge", city: "Plano" },
    { keyword: "Lake Bend", city: "Plano" },
    { keyword: "Lake Forest", city: "McKinney" },
    { keyword: "Lake Highlands", city: "Dallas" },
    { keyword: "Lakewood", city: "Dallas" },
    { keyword: "Lancaster", city: "Lancaster" },
    { keyword: "Lavon", city: "Lavon" },
    { keyword: "Legacy Hills", city: "Celina" },
    { keyword: "Legends Of Mckinney", city: "McKinney" },
    { keyword: "Lewisville", city: "Lewisville" },
    { keyword: "Liberty", city: "Melissa" },
    { keyword: "Lina Street Village", city: "Frisco" },
    { keyword: "Little Elm", city: "Little Elm" },
    { keyword: "Lone Star Ranch", city: "Frisco" },
    { keyword: "Lost Creek Ranch", city: "Allen" },
    { keyword: "Lucas", city: "Lucas" },

    // M–R
    { keyword: "Mallard Lakes", city: "McKinney" },
    { keyword: "Marina Vista", city: "Frisco" },
    { keyword: "Maxwell Creek", city: "Murphy" },
    { keyword: "McCreary", city: "Wylie" },
    { keyword: "McKinney", city: "McKinney" },
    { keyword: "Melissa", city: "Melissa" },
    { keyword: "Merriman Park", city: "Dallas" },
    { keyword: "Mesquite", city: "Mesquite" },
    { keyword: "Montgomery Farm", city: "Allen" },
    { keyword: "Moss Ridge", city: "McKinney" },
    { keyword: "Murphy", city: "Murphy" },
    { keyword: "Mustang Lakes", city: "Celina" },
    { keyword: "New Hope", city: "McKinney" },
    { keyword: "Newport Harbor", city: "The Colony" },
    { keyword: "North Creek", city: "Melissa" },
    { keyword: "Northwood Hills", city: "Dallas" },
    { keyword: "Oak Point", city: "Little Elm" },
    { keyword: "Oak Ridge", city: "Garland" },
    { keyword: "Parker Road", city: "Plano" },
    { keyword: "Parkside", city: "Allen" },
    { keyword: "Phillips Creek", city: "Frisco" },
    { keyword: "Plantation Resort", city: "Frisco" },
    { keyword: "Preston Meadow", city: "Plano" },
    { keyword: "Prestonwood", city: "Dallas" },
    { keyword: "Princeton", city: "Princeton" },
    { keyword: "Prosper", city: "Prosper" },
    { keyword: "Providence Village", city: "Providence Village" },
    { keyword: "Quail Creek", city: "Plano" },
    { keyword: "Richardson", city: "Richardson" },
    { keyword: "Richwoods", city: "Frisco" },
    { keyword: "Ridgeview", city: "Plano" },
    { keyword: "River Oaks", city: "Flower Mound" },
    { keyword: "Roanoke", city: "Roanoke" },
    { keyword: "Rockwall", city: "Rockwall" },

    // S–Z
    { keyword: "Sachse", city: "Sachse" },
    { keyword: "Saddlebrook", city: "Frisco" },
    { keyword: "Saginaw", city: "Saginaw" },
    { keyword: "Savannah", city: "Aubrey" },
    { keyword: "Seis Lagos", city: "Lucas" },
    { keyword: "Sequoia Bluffs", city: "Frisco" },
    { keyword: "Shadow Glen", city: "Garland" },
    { keyword: "Shaddock Creek", city: "Frisco" },
    { keyword: "Sherrill Park", city: "Richardson" },
    { keyword: "Shiloh", city: "Garland" },
    { keyword: "Silhouette", city: "Wylie" },
    { keyword: "Skyline", city: "Dallas" },
    { keyword: "Southfork", city: "Parker" },
    { keyword: "Spring Park", city: "Garland" },
    { keyword: "Spring Ridge", city: "Plano" },
    { keyword: "Starcreek", city: "Allen" },
    { keyword: "Starwood", city: "Frisco" },
    { keyword: "Stewart Peninsula", city: "The Colony" },
    { keyword: "Stonebriar", city: "Frisco" },
    { keyword: "Stonebridge Ranch", city: "McKinney" },
    { keyword: "Stoney Hollow", city: "Plano" },
    { keyword: "Suncreek", city: "Allen" },
    { keyword: "Sunset Pointe", city: "Little Elm" },
    { keyword: "Tanglewood", city: "McKinney" },
    { keyword: "Ten Oaks", city: "Allen" },
    { keyword: "The Colony", city: "The Colony" },
    { keyword: "The Fairways", city: "Frisco" },
    { keyword: "The Legends", city: "The Colony" },
    { keyword: "The Meadows", city: "Frisco" },
    { keyword: "The Trails", city: "Frisco" },
    { keyword: "The Villages", city: "Allen" },
    { keyword: "Timber Creek", city: "Plano" },
    { keyword: "Timberglen", city: "Dallas" },
    { keyword: "Town North", city: "Garland" },
    { keyword: "Travis College Hill", city: "McKinney" },
    { keyword: "Trinity Falls", city: "McKinney" },
    { keyword: "Turnbridge Manor", city: "Frisco" },
    { keyword: "Twin Creeks", city: "Allen" },
    { keyword: "Valley Creek", city: "Garland" },
    { keyword: "Van Alstyne", city: "Van Alstyne" },
    { keyword: "Village at Twin Creeks", city: "Allen" },
    { keyword: "Village Creek", city: "Plano" },
    { keyword: "Villages at Willow Bay", city: "Frisco" },
    { keyword: "Villages of Preston Meadow", city: "Plano" },
    { keyword: "Villas at Preston Creek", city: "Plano" },
    { keyword: "Virginia Hills", city: "McKinney" },
    { keyword: "Vista Oaks", city: "McKinney" },
    { keyword: "Vista of Eldorado", city: "McKinney" },
    { keyword: "Walnut Creek", city: "Garland" },
    { keyword: "Waterford Parks", city: "Allen" },
    { keyword: "Waterford", city: "Allen" },
    { keyword: "Waterstone", city: "Frisco" },
    { keyword: "Waterview", city: "Rowlett" },
    { keyword: "Watters Crossing", city: "Allen" },
    { keyword: "Waxahachie", city: "Waxahachie" },
    { keyword: "Wellington", city: "Plano" },
    { keyword: "West Allen", city: "Allen" },
    { keyword: "Westfalls Village", city: "Frisco" },
    { keyword: "West Plano", city: "Plano" },
    { keyword: "Whiffletree", city: "Plano" },
    { keyword: "White Rock", city: "Dallas" },
    { keyword: "Windsong Ranch", city: "Prosper" },
    { keyword: "Windsor Place", city: "Plano" },
    { keyword: "Winding Creek", city: "McKinney" },
    { keyword: "Woodbridge", city: "Wylie" },
    { keyword: "Woodcreek", city: "Fate" },
    { keyword: "Woodlands", city: "Allen" },
    { keyword: "Wylie", city: "Wylie" },
    { keyword: "Wynngate", city: "McKinney" },
    { keyword: "Yale Park", city: "Richardson" },

    // California areas
    { keyword: "Cherry Valley", city: "Cherry Valley" },
    { keyword: "Singleton Road", city: "Yucaipa" },
    { keyword: "Chapman Heights", city: "Yucaipa" },
    { keyword: "Whisper Ridge", city: "Yucaipa" },
    { keyword: "Parkview", city: "Yucaipa" },
    { keyword: "North End", city: "Yucaipa" },
    { keyword: "Crafton", city: "Yucaipa" },
    { keyword: "Fairway Canyon", city: "Beaumont" },
    { keyword: "Oak View", city: "Calimesa" },
    { keyword: "Wood Streets", city: "Riverside" },
    { keyword: "Magnolia Center", city: "Riverside" },
    { keyword: "La Sierra", city: "Riverside" },
    { keyword: "Arlanza", city: "Riverside" },
    { keyword: "South Park", city: "Riverside" },
    { keyword: "Victoria Grove", city: "Riverside" },
    { keyword: "Orchard", city: "Riverside" },
    { keyword: "North Grand Terrace", city: "Grand Terrace" },
    { keyword: "North Mead Valley", city: "Mead Valley" },
    { keyword: "Fieldcrest", city: "Moreno Valley" },
    { keyword: "Moreno Valley", city: "Moreno Valley" },
    { keyword: "Colton", city: "Colton" },
    { keyword: "Limonite", city: "Jurupa Valley" },
    { keyword: "Mission", city: "Jurupa Valley" },
    { keyword: "South Redlands", city: "Redlands" },
    { keyword: "East Redlands", city: "Redlands" },
    { keyword: "Olive Ave", city: "Redlands" },
    { keyword: "Citrus", city: "Redlands" },
    { keyword: "Chapman Heights", city: "Redlands" },
    { keyword: "Highland", city: "Highland" },
    { keyword: "Arrowhead", city: "San Bernardino" },
    { keyword: "San Bernardino", city: "San Bernardino" },
    { keyword: "University", city: "Loma Linda" },
    { keyword: "Panorama Point", city: "Loma Linda" },
    { keyword: "Cloverdale", city: "Loma Linda" },
    { keyword: "Sunnymead Ranch", city: "Moreno Valley" },
    { keyword: "Sunnymead Ranch Lake Club", city: "Moreno Valley" },
];

async function enrichCityAssignments() {
    console.log("🏙️ Enriching city assignments (JS mode)...");

    const { rows } = await pool.query(`
    SELECT id, location
    FROM nextdoor_messages
    WHERE (city IS NULL OR city = '')
      AND location IS NOT NULL
  `);

    let updatedCount = 0;

    for (const row of rows) {
        const match = cityMappings.find((m) =>
            row.location.toLowerCase().includes(m.keyword.toLowerCase())
        );

        if (match) {
            await pool.query("UPDATE nextdoor_messages SET city = $1 WHERE id = $2", [
                match.city,
                row.id,
            ]);
            updatedCount++;
        }
    }

    console.log(`✅ Updated ${updatedCount} city assignments`);
    return { recent_rows: rows.length, changed_rows: updatedCount };
}

(async () => {
    try {
        await enrichCityAssignments();
    } catch (err) {
        console.error("❌ Error in enrichCityAssignments:", err.message);
        process.exit(1);
    }
})();
