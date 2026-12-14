# Config-Driven CDK Stacks

* **Author:** Ian Cullinane
* **Date:** 2026-12-13

## Overview

This project builds an AWS CDK app (TypeScript) in `cloud-cdk-system` where one YAML file at the top of the repository controls the deployment. The file decides which stacks exist and what settings each stack gets. The goal is that useful changes, such as changing a setting, turning a stack on, or adding a value, are made by editing only the YAML and redeploying, with no TypeScript changes.

The pattern comes from `sheeta-games` (`lib/config.ts`, `bin/environment.ts`). Only the config-file pattern is reused, not its stacks or its weaknesses.

The first version deploys one stack: an API Gateway HTTP API in front of a Lambda function with inline code that returns `Hello world`.

* **Stacks:** one stack for now. Support for several stacks that depend on each other is planned, but the dependency rules are left until a second real stack needs them. The config format must still leave room for them.
* **Account and region:** one environment. The account and region come from the CDK environment variables (`CDK_DEFAULT_ACCOUNT`, `CDK_DEFAULT_REGION`), not from the YAML.
* **Presence rule:** if a stack has no key in the config, the stack is not built.
* **Bad config:** a wrong type or a missing required value stops `cdk synth` with an error that names the key. Unknown keys produce a warning (see the Analysis section, which recommends tightening this).
* **Proposed success criteria (not yet confirmed):**
  * From a fresh checkout, in an account and region that is already bootstrapped, `cdk deploy` creates the stack.
  * `curl` against the API returns the configured text.
  * Changing a value in the YAML, such as the response text or memory size, and redeploying takes effect with no TypeScript edits.

## Analysis

Seven independent reviewers read the concept: design, codebase details, scope, comprehension, implementation readiness, structure, and inventive contradictions. They also read the sheeta-games reference files and the GitHub Actions brief in this repo ([the GitHub Actions brief](../github-actions-cdk-deployment/brief.md)).

> **Verification caveat:** the reviewers had no documentation access. Items marked **[verify]** come from model memory. They must be checked against the pinned CDK version and current AWS docs before the design relies on them. One exception: the HTTP API import paths were checked against aws-cdk-lib 2.261.0 installed in `sheeta-games/node_modules`.

### 1. Removing a key from the YAML does not delete anything in AWS (all 7 reviewers)

"No key, no stack" only affects what `cdk synth` produces.

* `cdk deploy` and `cdk deploy --all` never delete a CloudFormation stack that has left the app. The old stack stays live, keeps costing money, and keeps any exports locked [verify].
* `cdk destroy <id>` likely needs the stack to still be in the app. After the key is removed, cleanup means running `aws cloudformation delete-stack` by hand [verify].

So the most important change, turning a stack off, cannot be done by editing only the YAML. Options:

* **(a)** A written procedure: destroy first, then remove the key.
* **(b)** Three states per stack: present (deployed), `enabled: false` (still synthesized so `cdk destroy` works, but not deployed), and absent.
* **(c)** A note printed at synth time that lists known stack types missing from the config.
* **(d)** A shared app tag on every stack, so orphaned stacks can be found.

### 2. Conflicts with [the GitHub Actions brief](../github-actions-cdk-deployment/brief.md) (all 7)

| Topic | This brief | [the GitHub Actions brief](../github-actions-cdk-deployment/brief.md) |
| --- | --- | --- |
| Stacks in v1 | One | Two or more with a cross-stack reference from day one. Single-stack is listed there as rejected by the author. |
| Account and region | Environment variables only | "One typed config file or GitHub variables"; move accounts by changing config |
| Stage wrapper | Not mentioned | All stacks inside one CDK `Stage` from day one, with a fixed naming pattern |
| Deploy command | `cdk deploy` | `cdk deploy --all` |
| Sharing values between stacks | Deferred | Must be decided (strong reference, weak reference, or SSM parameter) before stack two |

The account and region rules can be made to agree. In CI, OIDC credentials set the account and the workflow sets the region. An optional `expectedAccount` value in the YAML is checked against them, but does not choose them. The stack count and the Stage wrapper need a real decision.

The structure reviewer suggests keeping two documents linked by a short **interface contract**. It would list:

* the entry command;
* the config file path and how to override it;
* that synth needs no credentials;
* the stack naming pattern and whether a Stage is used;
* where the account and region come from;
* the deploy order guarantees.

### 3. A single-stack v1 cannot show that the multi-stack design works (scope, design, inventive)

Turning YAML into settings for one stack is about 20 lines of code. With one stack, a config-driven setup and a hard-coded one look the same.

Sheeta-games broke on four specific things:

1. deciding whether a stack is present;
2. dependencies between stacks;
3. passing typed objects between stacks (YAML cannot carry a VPC or a Lambda function object);
4. removal.

A one-stack v1 tests none of these. Two cheap ways to test them:

* **(a) Split the same resources into two stacks:** a `function` stack and an `api` stack that requires it. This adds no AWS resources. It exercises the dependency check, one cross-stack reference, and `--all`, and it lines up with [the GitHub Actions brief](../github-actions-cdk-deployment/brief.md). [verify] that the invoke permission lands in the API stack with no circular dependency.
* **(b) Keep one deployed stack, but test the multi-stack logic in unit tests** using two or three dummy stack types that are never deployed.

### 4. Warning on unknown keys hides typos (all 7)

* A misspelled stack key (`helo:`) means the stack is quietly not built. If it was already deployed, it is quietly orphaned (see section 1).
* A misspelled setting (`memroySize`) quietly falls back to the default. The redeploy then appears to do nothing, which breaks the second success criterion.
* No one reads warnings in CI.

Majority recommendation:

* An unknown key at the stack level is an **error**, because that set of names is fixed and known to the code.
* An unknown key inside a stack's settings is a **warning**. It gives the full path and a "did you mean `memorySize`?" suggestion.
* Warnings go through CDK's `Annotations`, so `cdk synth --strict` turns them into failures in CI [verify]. Local runs stay lenient and CI stays strict, with no custom flag.

Dissent: the zoom-out reviewer prefers an error on unknown keys everywhere. One reviewer prefers the reverse of the majority rule.

### 5. Stack names must not come from the YAML (6 of 7)

The YAML key, the CDK construct ID, and the CloudFormation stack name are three separate names. If the stack name comes from the YAML key, renaming the key creates a new stack and orphans the old one. Wrapping stacks in a `Stage` later also changes every stack name [verify].

Fix:

* Each stack type in code has a fixed ID. The YAML key only selects it.
* A snapshot test pins the generated resource IDs.
* Decide on the Stage now.

### 6. Do not spread YAML values into stack properties (6 of 7)

Sheeta passes `{...config.x, env}` into each stack. Combined with unknown keys being allowed, that lets YAML set stack-level properties such as `stackName`, `terminationProtection`, `crossRegionReferences` or `synthesizer`, and key order decides which value wins.

Fix: pass `{ env, config: validatedConfig }`. The config is one typed field and is never spread.

### 7. YAML text must not be pasted into Lambda source code (all 7)

If the response text is inserted into the inline code, quotes, backticks, `${` or backslashes break the function or inject code.

Fix:

* Keep the handler code fixed, and have it read the text from an environment variable (`RESPONSE_TEXT`). Changing the text is then a configuration update.
* Check the text length. Lambda environment variables share a 4 KB limit [verify].
* Inline code is about 4 KB maximum and CommonJS only. Use `exports.handler` with handler `index.handler` [verify].
* Pin the Node runtime explicitly.

### 8. A bare string return will not curl as `Hello world` (2 reviewers)

HTTP API uses payload format 2.0 by default. A plain string return is likely treated as a JSON body, so curl would show `"Hello world"` with quotes [verify].

Fix:

* Return `{ statusCode: 200, headers: { "content-type": "text/plain" }, body }`.
* Write the exact expected bytes into the success criteria.

### 9. Environment variable accounts can point at the wrong account, or at nothing (6 of 7)

* On a laptop with several AWS profiles, the deploy goes wherever the shell's credentials point.
* In Jest or a synth without credentials, the variables are unset. The stack then becomes "environment-agnostic", which produces a slightly different template [verify].

Fix:

* One `resolveEnv()` function.
* An optional `expectedAccount` in the YAML, used as a check. A mismatch fails. If the account is unset, deploy fails, and tests skip the check when a test flag is set.
* Print the resolved account and region during synth.

### 10. Config file location and empty cases are undefined (5 of 7)

Sheeta ships `config.example.yaml`, which suggests the real file is not committed. That breaks both "fresh checkout deploys" and CI. Sheeta also finds the file using `__dirname`, which breaks once the code is compiled into a `dist/` folder.

Fix:

* Commit `config.yaml` at the repo root.
* Allow an override with `cdk synth -c config=other.yaml`.
* A missing file is an error naming the full path.

Also define:

* what `hello:` (an empty value, which YAML reads as null) means, compared with `hello: {}` and with no key at all;
* whether a config with zero stacks is an error;
* what an empty file does.

### 11. Cost, abuse and visibility (3 reviewers)

The endpoint is public, has no authentication, and has no throttle. Abuse could use up the account-wide Lambda concurrency, which defaults to 1000 [verify]. The Lambda log group that AWS creates automatically has no retention period and is left behind on destroy [verify].

Fix, with defaults that the YAML can override:

* an explicit log group with retention that is deleted with the stack;
* an API throttle on the default stage [verify the CDK construct supports it];
* optionally, reserved concurrency for the function.

Two useful extras:

* a tag holding a hash of each stack's config, so AWS can show whether a YAML change was deployed;
* a shared app tag on every stack.

### 12. Smaller items

* Deploying needs a bootstrapped account even with inline code [verify]. Reword the success criterion and write down the `cdk bootstrap` command.
* The HTTP API constructs are stable in `aws-cdk-lib/aws-apigatewayv2` and `aws-cdk-lib/aws-apigatewayv2-integrations`. This was checked against 2.261.0. Do not copy examples that import the old `-alpha` packages.
* Pin exact versions of `aws-cdk-lib`, `constructs` and the `aws-cdk` CLI. Run a fresh `cdk init` rather than copying sheeta's `cdk.json` feature flags.
* Reject strings where numbers are expected (`"128"`), and do no type coercion. Watch for YAML 1.1 `yes`/`no` booleans. Reject duplicate keys.
* Add an `ApiUrl` stack output so the curl check can be scripted.
* Keep secrets out of the YAML. `cdk.json` holds CDK settings only; the YAML holds app settings.
* Sheeta hygiene: `config.example.yaml` line 33 contains a real-looking IAM user ARN with an account ID. Lines 7-9 describe the opposite of the actual behavior.

### Inventive contradictions

| Trade-off accepted as unavoidable | How to remove it |
| --- | --- |
| Editing only YAML vs TypeScript type safety (YAML arrives at runtime) | One runtime schema per stack, with the TypeScript type generated from it. Synth becomes the type check. |
| Strict validation vs lenient unknown keys | Split the keys: the stack level is closed (error), keys inside a stack warn with suggestions, and `--strict` lets CI choose strictness. |
| Config decides existence vs safe deletion | `enabled: false` state, a note for missing stacks, and fixed stack IDs. |
| One stack now vs proving many stacks | Registry loop plus dummy stacks in tests, or the function/api split. |
| Defer dependencies vs leave room for them | Fix the stack factory signature `(scope, id, config, deps)` and a `requires` list in code now. Put stacks under a `stacks:` key. |
| YAML-driven text vs stable Lambda code | Pass data through environment variables and keep the code fixed. |

### Ideal final result

* An engineer edits only `config.yaml`.
* Each stack has one schema. That schema provides:
  * the TypeScript type;
  * runtime validation with exact key paths;
  * typo suggestions;
  * editor hints.
* `bin/` is a generic loop over a registry of stack types and never names a stack. Adding a stack type is one new file plus one registry line.
* Dependencies are declared in code and checked at synth, with errors that name both keys.
* Stack names are fixed, so no YAML edit can rename and replace a stack.
* Removing a stack never quietly leaves infrastructure behind.

### Recommended structure

All seven reviewers agreed on four layers, each depending only on the one before:

1. **Schema:** one per stack, stored next to that stack. It produces both the validator and the TypeScript type.
2. **Loader:**
   * A pure `parseConfig(raw)` function with no file or environment access, plus a thin `loadConfig(path)` wrapper.
   * Checks stack keys against the registry and validates each stack's settings.
   * Reports **all** errors at once, with path, expected type and the actual value.
   * Runs before any stack is created.
3. **Registry:**
   * A plain object listing each stack type: YAML key, fixed stack ID, schema, factory function, and required stacks.
   * `bin/` builds the stacks in dependency order.
4. **Stacks:** each receives `{ env, config }` and never sees raw YAML.

Proposed YAML shape:

```yaml
version: 1
app:
  name: cloud-cdk-system
  tags: { Environment: dev, Project: cloud-cdk-system }
  expectedAccount: "123456789012"   # optional check, not the source
stacks:
  helloApi:
    responseText: Hello world
    memorySize: 128
    logRetentionDays: 7
```

Dependencies live in TypeScript (`requires`), not in YAML, because the values passed between stacks are typed objects. Wait to add any YAML syntax for dependencies until the sharing method is chosen.

### Tests first (your global TDD rule)

The design phase must list these before any code is written.

**Loader unit tests:**

* a valid config parses;
* a wrong type names the path;
* a missing required value names the path;
* several errors are reported together;
* an unknown stack key is an error;
* an unknown key inside a stack warns;
* empty, null and zero-stack configs follow the chosen rule;
* a YAML syntax error reports file and line;
* a missing file names the path;
* the override path wins.

**Synth tests:**

* key present gives one stack with the fixed name;
* key absent gives no stack;
* memory size and the `RESPONSE_TEXT` variable match the YAML;
* the runtime is pinned;
* there is one HTTP API with a route, integration and permission;
* the `ApiUrl` output exists;
* log retention is set;
* a resource-ID snapshot;
* an `expectedAccount` mismatch throws;
* a YAML-only change alters only the expected properties.

**Manual acceptance:**

* a fresh clone deploys and curl returns the exact bytes;
* a text-only edit changes only `config.yaml` and keeps the same URL;
* a bad type exits non-zero and names the key;
* the removal procedure leaves nothing behind.

## Goals vs. Non-Goals

* **In-Scope Goals:**
  * One committed `config.yaml` at the repo root, with an `app:` block and a `stacks:` block, and an override via `-c config=`.
  * Only stacks listed in the config are built.
  * A per-stack schema that is both the validator and the TypeScript type. All errors are reported in one run, with no type coercion.
  * Unknown stack keys are errors. Unknown setting keys are warnings with suggestions.
  * A registry in code with fixed stack IDs and `requires` lists. The account and region are set in one place. Config is never spread into stack properties.
  * An optional `expectedAccount` check.
  * The v1 stack:
    * HTTP API and inline Node Lambda with a fixed handler;
    * response text passed as an environment variable;
    * memory size and log retention configurable from the YAML;
    * plain-text 200 response;
    * `ApiUrl` output.
  * Proof that multiple stacks work, either as a function/api split or as dummy stacks in tests. **The author decides which.**
  * A written procedure for removing a stack.
  * Tests written first. Exact version pins. The bootstrap command written down.
* **Out-of-Scope Non-Goals:**
  * Automatically deleting stacks whose keys are removed.
  * Defining new stack types in YAML. New types and new settings are TypeScript changes. The YAML turns stacks on and sets declared values.
  * Dependency or cross-stack reference syntax in the YAML.
  * Multiple environments, per-environment overrides, promotion between environments.
  * Secrets in the YAML.
  * The GitHub Actions pipeline itself (covered by [the GitHub Actions brief](../github-actions-cdk-deployment/brief.md)).
  * Custom domains, authentication, WAF.
  * Bundled (non-inline) Lambda code.
  * Account or region taken from the YAML.

## Alternatives Weighed

* **Splitting API Gateway and Lambda into two stacks for v1.** Rejected by the author in favor of one stack, because both resources naturally belong together and dependencies can be discovered later. The reviewers ask the author to reconsider (Analysis section 3), since this conflicts with [the GitHub Actions brief](../github-actions-cdk-deployment/brief.md).
* **Account and region in the YAML.** Rejected by the author: one environment, and the values come from environment variables. An optional `expectedAccount` check is proposed in their place.
* **Sheeta's `load(raw) as AppConfig` type cast.** Rejected: it does no validation, and it types every stack as required while the code treats them as optional.
* **Typed `config.ts` (`satisfies AppConfig`) instead of YAML.** The compiler would validate for free and reject unknown keys, with no schema library. Not yet decided. It breaks the "edit only YAML" goal and lets config contain logic.
* **CDK context (`cdk.json` / `-c`) as the main config store.** Rejected as the main store: it is flat, uses plain strings, and is mixed with CDK framework settings. It is fine for choosing which config file to load.
* **Top-level stack keys (sheeta style) instead of a `stacks:` block.** Not recommended by 6 of 7 reviewers. A separate block makes unknown-stack detection exact and avoids clashes with app-level keys.
* **One `if (config.x)` per stack instead of a registry.** Simpler with one stack, but it proves nothing, and it is the pattern that led to sheeta's scattered checks.
* **Lambda Function URL instead of HTTP API.** Rejected by the author in favor of HTTP API.
* **Projen, cdk-pipelines-github, SAM.** None of these switches stacks on or off from YAML. Not worth adding.

## Key Decisions & Staging for Next Steps

**Decided:**

* Build in `cloud-cdk-system`, copying only the config-file pattern from sheeta-games.
* v1 resources: HTTP API, inline Lambda, `Hello world` response.
* One environment, with account and region from environment variables.
* Missing key means the stack is not built.
* Bad types and missing values fail synth with the key named.

**Open, to settle before `/egm-draft`:**

1. **Reconcile with [the GitHub Actions brief](../github-actions-cdk-deployment/brief.md):** one stack or two in v1? Is a `Stage` used, and what is the naming pattern? Is this `config.yaml` the "one typed config file" that brief mentions? Two documents with an interface contract, or one?
2. **Proving multi-stack:** dummy stacks in tests, or a second deployed stack?
3. **Removal:** a written procedure, `enabled: false`, a shared tag, or a combination?
4. **Unknown keys:** the majority split (stack level errors, setting level warns), or errors everywhere? Will CI run `cdk synth --strict`?
5. **YAML shape:** `app:` plus `stacks:`, and a `version:` field?
6. **Two copies of one stack type:** will this ever be needed? If so, each entry needs a `type:` field.
7. **Empty cases:** what `helloApi:` with no value means, and whether zero stacks is an error.
8. **`expectedAccount`:** adopt it, and decide what happens when the account is unset.
9. **Response contract:** exact bytes, content type, and route (`$default` or `GET /`).
10. **Toolchain:**
    * validation library (zod, valibot, or typebox with ajv);
    * YAML parser (`yaml` gives line numbers);
    * test runner;
    * exact pins.
11. **Throttle and concurrency defaults** for the public endpoint, or accept the risk.
12. **Default branch:** `trunk` or `main`.
