# Asqatasun (RGAA 4.1.2 rule engine) — local, in Docker

Asqatasun is the open-source engine that implements RGAA test by test. It needs a browser inside the container
(the published image lacks Firefox/geckodriver, so we derive one) and it refuses to audit private or local hosts
on its page API, so audit through the **scenario** API with a site container on a private Docker network.

```sh
docker build -t qa-asqatasun:6.0.0-rc.6 tools/asqatasun
docker network create a11y
# serve the site from a container (the host firewall usually blocks container -> host)
docker run -d --rm --name site --network a11y --network-alias site.example -v "$PWD/public":/srv:ro \
  python:3.12-alpine python -I -m http.server 80 --directory /srv
docker run -d --rm --name asqa --network a11y -p 127.0.0.1:8985:8080 qa-asqatasun:6.0.0-rc.6
```

Default credentials of the image are public (admin@asqatasun.org / myAsqaPassword): keep the port on 127.0.0.1.
The database is in memory: after every restart, create a contract again.

```sh
U=admin@asqatasun.org:myAsqaPassword J=Content-Type:application/json
curl -s -u $U -H $J -X PUT http://127.0.0.1:8985/api/v0/contract -d '{"userId":1,"label":"local audit","beginDate":"2026-01-01T00:00:00.000Z","endDate":"2030-01-01T00:00:00.000Z","functionalities":["PAGES","SCENARIO","DOMAIN","UPLOAD"],"options":{},"referentials":["RGAA_4_1_2"]}'
# -> contract id (2 on a fresh container). Then a Selenium IDE JSON scenario that opens each page:
curl -s -u $U -H $J -X POST http://127.0.0.1:8985/api/v0/audit/scenario/run -d @scenario.json   # see scenario.example.json
curl -s -u $U -H $J http://127.0.0.1:8985/api/v0/audit/<id>            # status and marks
curl -s -u $U -H $J http://127.0.0.1:8985/api/v0/audit/<id>/tests      # CSV: one line per RGAA test, PASSED/FAILED/NMI/NA
```

NMI ("needs more information") is a manual test, not a pass. Use FAILED lines as leads and verify each by hand.

Scenario pitfalls seen on the ASAP audit:

- The scenario must list every page in `tests` of its suite (`suites[0].tests` holds the ids of every test
  block). A page whose test id is missing there is silently not audited: count the pages in the result.
- The service answers nothing while it starts (about a minute): retry with `curl -v` before concluding.
- Keep one value per variable, as above. Putting several curl options in one variable works in bash but not
  in zsh, which does not split it into words: the call then fails with 401 and the audit id is empty.
- Rule 8.9.1 flags empty elements used for decoration, such as an empty `<li>` that draws a moving highlight.
