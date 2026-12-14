#!/usr/bin/env node
import { buildApp } from '../lib/build-app';
import { loadConfig } from '../lib/config';

buildApp(loadConfig());
