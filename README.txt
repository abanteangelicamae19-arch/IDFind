IDFind - Shared Network Server Demo (Dashboard + Claims Fixed)

This version uses SR Code as the only student identifier for matching lost and found IDs. The separate Student ID Number field has been removed. This version uses one shared Node.js server for reports, found-ID listings,
claim requests, admin verification, student My Activity claim history, and
dashboard counters. Student pages refresh dashboard, found IDs, and the
signed-in student's own claim history every 3 seconds. Admin reports and
claims are stored in private-data/reports.json and private-data/claims.json.

RUN ON THE ADMIN/HOST COMPUTER
1. Install Node.js LTS.
2. Extract this ZIP into one folder.
3. Open that folder in File Explorer.
4. Click the address bar, type cmd, and press Enter.
5. Run: node server.js
6. Keep the Command Prompt open.
7. Open the student page: http://localhost:3000/index.html
8. Open the admin page: http://localhost:3000/admin.html

OTHER COMPUTERS ON THE SAME CAMPUS WI-FI/LAN
1. On the host computer, run ipconfig and find its IPv4 Address.
2. Allow Node.js through Windows Firewall on Private networks.
3. On student computers, open http://HOST-IP:3000/index.html
4. On the admin computer, open http://HOST-IP:3000/admin.html
5. All devices must be on the same reachable network. Keep the host computer
   and its Command Prompt/server running.

ADMIN LOGIN
Demo password: admin123

IMPORTANT
- Stop an older server first with Ctrl+C before starting this version.
- If port 3000 is already in use, stop the old Node process/server.
- Do not open index.html by double-clicking it. Use the localhost URL so
  browser requests reach server.js.
- The server must be running for shared dashboard updates and claims.
- IDENTIFIER: SR Code is the only identifier used to match a lost ID report,
  a found ID report, and the owner's account. Do not enter a separate Student ID Number.
- IMPORTANT CLAIM FLOW: Admin must first click "Verify found ID" on a Found
  report. Only then will it appear as Available to students. The student must
  be signed in using the same SR Code recorded on the found-ID report. The
  Request claim button appears only when that SR Code matches. After the
  student submits, the request appears in both My Activity > My claim requests
  and Admin Portal > Claim Requests (refreshes automatically within 3 seconds).
- Shared report and claim records are stored in private-data/reports.json
  and private-data/claims.json. Back these files up before resetting data.
- Existing browser localStorage from older versions is not automatically
  migrated. New submissions through this version are saved to the server.

CLASSROOM DEMO SECURITY
This is a LAN classroom demo, not production-ready. It uses a demo admin
password and stores personal data. For real campus deployment, add HTTPS,
secure password hashing, rate limits, CSRF protection, stronger server-side
account authentication, access controls, validation, and regular backups.
