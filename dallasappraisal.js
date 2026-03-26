const fs = require("fs");
const csv = require("csv-parser");

const inputFile = "./dallasappraisal.csv";  // your CSV name
const outputFile = "./dallas_appraisal_report.html";

const rows = [];

fs.createReadStream(inputFile)
    .pipe(csv())
    .on("data", (data) => rows.push(data))
    .on("end", () => {

        function escapeHtml(text){
            if(!text) return "";
            return text
                .replace(/&/g,"&amp;")
                .replace(/</g,"&lt;")
                .replace(/>/g,"&gt;");
        }

        function money(val){
            if(!val) return "";
            return "$" + Number(val).toLocaleString();
        }

        let html = `
<html>
<head>
<title>Dallas Appraisal Leads</title>

<style>
body{
font-family: Arial;
padding:40px;
background:#f5f6fa;
}

h1{
margin-bottom:30px;
}

table{
width:100%;
border-collapse:collapse;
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

.value{
font-weight:bold;
color:#1a7f37;
}

</style>

</head>

<body>

<h1>Dallas High Value Property Leads</h1>

<table>

<thead>
<tr>
<th>Owner</th>
<th>Address</th>
<th>City</th>
<th>Value</th>
<th>Phone</th>
<th>Assigned Company</th>
</tr>
</thead>

<tbody>
`;

        rows.forEach(r => {

            html += `
<tr>
<td>${escapeHtml(r.owner_name1)}</td>
<td>${escapeHtml(r.property_address)}</td>
<td>${escapeHtml(r.property_city)}</td>
<td class="value">${money(r.tot_val)}</td>
<td>${escapeHtml(r.phone)}</td>
<td>${escapeHtml(r.company_name)}</td>
</tr>
`;

        });

        html += `
</tbody>
</table>

</body>
</html>
`;

        fs.writeFileSync(outputFile, html);

        console.log("✅ Dallas appraisal report generated:", outputFile);

    });