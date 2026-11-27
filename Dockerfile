FROM prairielearn/workspace-vscode-python:latest

ENV PATH="/opt/node/bin:/usr/local/bin:${PATH}"
ENV XDG_CACHE_HOME="/tmp/opencode-cache"

# Tell PrairieLearn to strip its container URL prefix before proxying to code-server.
EXPOSE 8080
LABEL com.prairielearn.workspace.port="8080" \
      com.prairielearn.workspace.rewrite-url="true" \
      com.prairielearn.workspace.home="/home/coder/workspace"

USER root

RUN apt-get update && apt-get install -y --no-install-recommends xz-utils && rm -rf /var/lib/apt/lists/*

ARG CLOUDFLARED_VERSION=2026.9.1
RUN curl -fsSL "https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_VERSION}/cloudflared-linux-amd64" -o /usr/local/bin/cloudflared \
    && echo "03f1f25d1cc93b9ad6c60569d44060bc4f17ed97075760ed8cfca4b12dcd68cc  /usr/local/bin/cloudflared" | sha256sum -c - \
    && chmod 0755 /usr/local/bin/cloudflared

RUN mkdir -p /opt && curl -fsSL https://nodejs.org/dist/v22.19.0/node-v22.19.0-linux-x64.tar.xz | tar -xJ -C /opt \
    && mv /opt/node-v22.19.0-linux-x64 /opt/node \
    && npm install -g --ignore-scripts @earendil-works/pi-coding-agent

RUN mkdir -p /opt/opencode && export HOME=/opt/opencode && curl -fsSL https://opencode.ai/install | bash
RUN mkdir -p /tmp/opencode-cache && chmod 1777 /tmp/opencode-cache

COPY opencode.json /opt/opencode-config/opencode.json
COPY opencode-wrapper /usr/local/bin/opencode
COPY workspace-entrypoint /usr/local/bin/workspace-entrypoint
RUN chmod 0755 /usr/local/bin/opencode /usr/local/bin/workspace-entrypoint

ENTRYPOINT ["/usr/bin/pl-gosu-helper.sh", "/usr/local/bin/workspace-entrypoint"]

USER coder

RUN uv pip install --python /home/coder/.venv/bin/python jupyter ipykernel
RUN uv pip install --python /home/coder/.venv/bin/python \
    torch==2.9.1 \
    --index-url https://download.pytorch.org/whl/cpu

RUN code-server --disable-telemetry --force --install-extension sst-dev.opencode \
    --install-extension ms-python.python \
    --install-extension ms-python.vscode-python-envs \
    --install-extension ms-toolsai.jupyter \
    --install-extension google.colab \
    && rm -rf /home/coder/.local/share/code-server/CachedExtensionVSIXs

RUN python -c 'import json; from pathlib import Path; p = Path("/home/coder/.local/share/code-server/User/settings.json"); settings = json.loads(p.read_text()); settings.update({"workbench.browser.dataStorage": "workspace", "workbench.browser.enableRemoteProxy": True, "workbench.browser.openLocalhostLinks": True, "workbench.browser.showInTitleBar": True, "python.defaultInterpreterPath": "/home/coder/.venv/bin/python"}); p.write_text(json.dumps(settings, indent=2) + "\n")'

# Tools for the reproducibility labs: pdftotext (poppler-utils) to read papers, libgomp1 for LightGBM,
# CPU-only XGBoost (xgboost-cpu is the same "xgboost" module, without the ~300 MB of GPU libraries), and torchvision (for VGG19).
# These are at the end so that a rebuild reuses the cached layers above.
USER root
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils libgomp1 && rm -rf /var/lib/apt/lists/*
USER coder
RUN uv pip install --python /home/coder/.venv/bin/python xgboost-cpu==3.4.1 lightgbm==4.7.0
RUN uv pip install --python /home/coder/.venv/bin/python \
    torchvision==0.24.1 \
    --index-url https://download.pytorch.org/whl/cpu

WORKDIR "/home/coder/workspace"
