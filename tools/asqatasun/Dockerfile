# Asqatasun (RGAA 4.1.2 automated checks) with the browser it needs. The published standalone image expects
# Firefox at /opt/firefox/firefox and geckodriver at /opt/geckodriver but ships neither.
#   docker build -t deos-asqatasun:6.0.0-rc.6 tools/a11y/asqatasun
# Default API account of the image: admin@asqatasun.org / myAsqaPassword (local use only, bind to 127.0.0.1).
FROM asqatasun/asqatasun-server-standalone:6.0.0-rc.6
RUN apk add --no-cache firefox-esr geckodriver font-dejavu font-noto \
 && mkdir -p /opt/firefox \
 && ln -sf "$(command -v firefox-esr)" /opt/firefox/firefox \
 && ln -sf "$(command -v geckodriver)" /opt/geckodriver \
 && /opt/firefox/firefox --version && /opt/geckodriver --version | head -1
