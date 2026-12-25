// Contract verification domain: compile-verify, Sourcify and manual verification
// panels. English stays byte-identical to the pre-i18n rendering.

export const contractVerify = {
  'contractVerify.requestFailed': 'Verification request failed.',
  'contractVerify.tryAgainSoon': '{message} Try again in a moment.',
  'contractVerify.removeFileAria': 'Remove {name}',
  'contractVerify.unknown': 'unknown',

  // Sourcify verification panel.
  'contractVerify.sourcify.intro':
    'Pick the contract\'s metadata.json (from your build\'s artifacts) and the Solidity source files it references — the same bundle Sourcify\'s own verifier takes. The submission goes through this explorer\'s backend and refreshes the source here on success.',
  'contractVerify.sourcify.filesAria': 'Verification files',
  'contractVerify.sourcify.readingFiles': 'Reading files…',
  'contractVerify.sourcify.metadataRequired':
    'metadata.json is required — add it (and the sources it references) before submitting.',
  'contractVerify.sourcify.tooMany': 'Too many files — the limit is {max}.',
  'contractVerify.sourcify.tooBig': 'Selected files total {total} — the limit is 2 MB.',
  'contractVerify.sourcify.submitting': 'Verifying…',
  'contractVerify.sourcify.submit': 'Verify via Sourcify',
  'contractVerify.sourcify.verified': 'Verified ({status}) — source refreshed',
  'contractVerify.sourcify.unsupportedChain':
    'Sourcify does not support this chain: {message}',
  'contractVerify.sourcify.chainNotSupported': 'chain not supported',
  'contractVerify.sourcify.refused': 'Sourcify refused the verification.',

  // Manual (local trust) verification panel.
  'contractVerify.manual.abiRequired': 'Paste the contract ABI (JSON array).',
  'contractVerify.manual.abiNotArray': 'ABI must be a JSON array — an object or bare value is not one.',
  'contractVerify.manual.abiEmpty': 'ABI array is empty — at least one entry is required.',
  'contractVerify.manual.abiInvalidJson': 'Not valid JSON — the ABI must parse as a JSON array.',
  'contractVerify.manual.requestFailed': 'Request failed.',
  'contractVerify.manual.markNotFound':
    'No manual mark was found — the contract may have been re-verified or the mark already removed.',
  'contractVerify.manual.savedNotice': 'Local trust mark saved — the source below now reflects it.',
  'contractVerify.manual.notConfirmed':
    'The backend did not confirm the manual mark — refreshing to see the actual state.',
  'contractVerify.manual.removedNotice':
    'Local trust mark removed — the contract is unverified again unless a remote verifier covers it.',
  'contractVerify.manual.markedIntro':
    'This contract carries a {mark}: an ABI (and optional source) pasted locally and stored in this explorer\'s database. It is a local trust annotation, {notCrypto} — nothing was matched against on-chain bytecode. The mark lives only in this explorer\'s database; it is not shared anywhere unless your server is. Remove it and re-paste to change what is stored.',
  'contractVerify.manual.markPhrase': 'manual verification mark',
  'contractVerify.manual.notCryptographic': 'not cryptographic verification',
  'contractVerify.manual.supersededNote':
    'If Sourcify later verifies this contract, the next fetch supersedes the local mark with the cryptographic result.',
  'contractVerify.manual.removing': 'Removing…',
  'contractVerify.manual.remove': 'Remove local trust mark',
  'contractVerify.manual.unmarkedIntro':
    'For contracts the remote verifiers cannot cover (anvil, Hardhat, private deployments): paste the ABI to mark this contract as {trusted}. This is a local trust annotation, {notCrypto} — nothing is matched against on-chain bytecode. It is stored in this explorer\'s database and not shared anywhere unless your server is.',
  'contractVerify.manual.trustedLocally': 'trusted locally',
  'contractVerify.manual.abiLabel': 'ABI (JSON array, required)',
  'contractVerify.manual.abiOk': 'ABI parses as a non-empty JSON array.',
  'contractVerify.manual.nameLabel': 'Contract name (optional)',
  'contractVerify.manual.sourceLabel': 'Source code (optional)',
  'contractVerify.manual.saving': 'Saving…',
  'contractVerify.manual.submit': 'Mark as trusted locally',

  // Compile verification panel.
  'contractVerify.compile.intro':
    'Verify by compiling locally: the backend downloads the selected solc build from binaries.soliditylang.org (cached under data/solc-cache — internet needed once per version), recompiles your input, and matches the runtime bytecode against this chain\'s own RPC. Works on private chains Sourcify does not cover; a metadata-hash difference alone still counts as a match and is reported.',
  'contractVerify.compile.jsonMustBeObject':
    'The input must be a JSON object (Standard JSON input or a Hardhat build-info file).',
  'contractVerify.compile.jsonInvalid':
    'Not valid JSON — paste the Standard JSON input object (or a Hardhat build-info file verbatim).',
  'contractVerify.compile.artifactNotJson':
    'That file is not valid JSON — pick the Foundry out/<Contract>.json artifact or a Hardhat build-info file.',
  'contractVerify.compile.artifactNeither':
    'That file is neither a Foundry out/<Contract>.json artifact (abi, deployedBytecode and metadata) nor a Hardhat build-info file (input and solcVersion).',
  'contractVerify.compile.artifactIncomplete':
    'Foundry artifact found, but its metadata is incomplete (needs compiler.version, settings and sources) — rebuild with forge build and pick out/<Contract>.json again.',
  'contractVerify.compile.compilerVersionLabel': 'Compiler version',
  'contractVerify.compile.compilerLoading': 'Loading compiler versions…',
  'contractVerify.compile.compilerNone': 'No compiler versions available',
  'contractVerify.compile.compilerSelect': 'Select a version',
  'contractVerify.compile.prerelease': 'prerelease',
  'contractVerify.compile.compilerListUnavailable': 'Compiler list unavailable.',
  'contractVerify.compile.preselectedHint':
    'Preselected from the pasted build\'s compiler ({version}) — change it if the on-chain code was built with another.',
  'contractVerify.compile.listUnavailableHint': '{message} — compile verification needs it.',
  'contractVerify.compile.artifactBoxTitle': 'From a local build — no manual JSON',
  'contractVerify.compile.artifactBoxHint':
    'Pick a Foundry {artifact} artifact and the project directory (the folder holding {toml}): the Standard JSON input below is assembled from the artifact\'s compiler metadata and the source files on disk. A Hardhat {buildInfo} file works in the artifact picker verbatim — no directory needed.',
  'contractVerify.compile.artifactLabel':
    'Build artifact (Foundry out/<Contract>.json or Hardhat build-info)',
  'contractVerify.compile.sourcesDirLabel':
    'Project directory (Foundry only — the folder holding foundry.toml)',
  'contractVerify.compile.artifactReadFailed':
    'The build artifact file could not be read — {error}.',
  'contractVerify.compile.unknownError': 'unknown error',
  'contractVerify.compile.sourceReadFailed': 'A source file could not be read — {error}.',
  'contractVerify.compile.unnamedContract': 'unnamed contract',
  'contractVerify.compile.sourceFiles.one': '{count} source file',
  'contractVerify.compile.sourceFiles.other': '{count} source files',
  'contractVerify.compile.artifactSourcesPicked':
    '{files} picked — now pick the Foundry out/<Contract>.json artifact (or a Hardhat build-info file) to assemble the input.',
  'contractVerify.compile.artifactLoadedHint':
    'Foundry artifact loaded ({contract}, solc {version}) — pick the project directory (the folder holding foundry.toml) to read its {files}.',
  'contractVerify.compile.artifactMissing':
    '{count} of {files} in the metadata were not found in the picked directory — the Standard JSON input was not filled. Missing: {missing}',
  'contractVerify.compile.artifactResolved':
    'Foundry artifact resolved — {matched}/{total} source files matched; Standard JSON filled above.',
  'contractVerify.compile.readingSources': 'Reading {files} from the picked directory…',
  'contractVerify.compile.inputLabel':
    'Standard JSON input (a Hardhat build-info file works verbatim)',
  'contractVerify.compile.buildInfoDetected':
    'Hardhat build-info detected — its {input} object is submitted (the backend accepts the file either way).',
  'contractVerify.compile.contractNameLabel': 'Contract name (optional)',
  'contractVerify.compile.contractNamePlaceholder':
    'e.g. Storage or contracts/Storage.sol:Storage — required when the input compiles to several contracts',
  'contractVerify.compile.submitting': 'Compiling & comparing…',
  'contractVerify.compile.submit': 'Verify by compiling',
  'contractVerify.compile.submittingHint':
    'Compiling runs on this explorer\'s server and can take a while the first time a version is used (the ~9 MB compiler build is downloaded once).',
  'contractVerify.compile.bytecodeMismatch': 'The recompiled bytecode does not match.',
  'contractVerify.compile.backendAnswered': 'The backend answered "{kind}" without a match.',
  'contractVerify.compile.timeBudget':
    'The compile run exceeded its time budget — try a smaller input or a compiler version already downloaded.',
  'contractVerify.compile.verifiedExact':
    'Verified — recompiled bytecode matches the on-chain code exactly ({name}, solc {version}). Source saved and marked verified.',
  'contractVerify.compile.verifiedMetadataOnly':
    'Verified — bytecode matches after ignoring the metadata hash ({name}, solc {version}). Source saved and marked verified. The auxdata differs:',
  'contractVerify.compile.auxOnChain': 'on-chain: {value}',
  'contractVerify.compile.auxRecompiled': 'recompiled: {value}',
  'contractVerify.compile.mismatchHint':
    '{message} Check the compiler version, optimizer settings, and that the contract was not deployed with constructor arguments baked into runtime values (immutables).',
  'contractVerify.compile.noErrorDetail': 'The compiler reported errors without detail.',
  'contractVerify.compile.none': '(none)',
} as const;

export type ContractVerifyMessages = typeof contractVerify;
