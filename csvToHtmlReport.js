const fs = require("fs");
const csv = require("csv-parser");

const inputFile = "./recentmessages.csv";   // change if your CSV has a different name
const outputFile = "./recent_nextdoor_leads_report.html";

const rows = [];

fs.createReadStream(inputFile)
    .pipe(csv())
    .on("data", (data) => rows.push(data))
    .on("end", () => {

        // group rows by day
        const grouped = {};

        rows.forEach(r => {
            const date = new Date(r.timestamp || r.Timestamp || Date.now())
                .toISOString()
                .slice(0,10);

            if (!grouped[date]) grouped[date] = [];
            grouped[date].push(r);
        });

        let html = `
    <html>
    <head>
        <title>Nextdoor Leads Report</title>
        <style>
            body{
                font-family: Arial;
                padding:40px;
                background:#f5f6fa;
            }
            h2{
                margin-top:40px;
                border-bottom:2px solid #ddd;
                padding-bottom:8px;
            }
            table{
                width:100%;
                border-collapse:collapse;
                margin-top:10px;
                background:white;
            }
            th,td{
                padding:10px;
                border:1px solid #ddd;
                text-align:left;
            }
            th{
                background:#f2f2f2;
            }
            tr:nth-child(even){
                background:#fafafa;
            }
        </style>
    </head>
    <body>

    <h1>Nextdoor Possible Leads Report</h1>
    `;

        Object.keys(grouped)
            .sort()
            .reverse()
            .forEach(day => {

                html += `<h2>${day}</h2>`;
                html += `
        <table>
        <thead>
        <tr>
            <th>ID</th>
            <th>Lead Type</th>
            <th>Description</th>
        </tr>
        </thead>
        <tbody>
        `;

                grouped[day].forEach(r => {
                    html += `
          <tr>
            <td>${r.id || ""}</td>
            <td>${r.lead_type || ""}</td>
            <td>${r.description || ""}</td>
          </tr>
          `;
                });

                html += "</tbody></table>";
            });

        html += "</body></html>";

        fs.writeFileSync(outputFile, html);

        console.log("✅ HTML report generated:", outputFile);
    });