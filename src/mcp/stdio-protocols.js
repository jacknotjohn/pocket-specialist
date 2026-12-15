#!/usr/bin/env node
// Run the protocol server over stdio, so any MCP client (Claude Code, Claude
// Desktop, another agent) can use the same library the demo uses.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ProtocolStore } from "../core/store.js";
import { createProtocolServer } from "./protocol-server.js";

const store = new ProtocolStore();
await store.init();
await createProtocolServer(store).connect(new StdioServerTransport());
