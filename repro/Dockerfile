# The workspace image for the "Can you trust the result?" lab: the course's VS Code + OpenCode image, with
#  - the OpenCode session database kept in the workspace home (so that sessions survive a restart),
#  - a plugin that saves each session to agent-sessions/<id>.json after every turn of the agent,
#  - the course's skills for the agent (skills/),
#  - the models that the course provides through NRP (opencode.json), with qwen3 as the default.
# Build from the parent folder of this one:  docker build -t ffund/workspace-vscode-opencode-repro repro
FROM ffund/workspace-vscode-opencode:2026-11-24

USER root
COPY opencode-wrapper /usr/local/bin/opencode
COPY opencode.json /opt/opencode-config/opencode.json
COPY AGENTS.md /opt/opencode-config/AGENTS.md
COPY plugins /opt/opencode-config/plugins
COPY skills /opt/opencode-config/skills
RUN chmod 0755 /usr/local/bin/opencode && chmod -R a+rX /opt/opencode-config
USER coder
WORKDIR "/home/coder/workspace"
