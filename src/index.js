const fs = require('fs');
const path = require('path');
const Parser = require('./parser');
const CodeWriter = require('./codeWriter');


const inputPath = process.argv[2];


function validatePathIsProvided() {
  if (!inputPath) { // no path provided
    console.error('Error: No input path provided.');
    console.error('Usage: npm start <input.vm | input-directory>');
    process.exit(1);
  }
}

function validatePathExists() {
  if (!fs.existsSync(inputPath)) { // path does not exist
    console.error(`Input path not found: ${inputPath}`);
    process.exit(1);
  }
}

function checkPathOrDirectory() {
  const stat = fs.statSync(inputPath);
  if (!stat.isDirectory() && !stat.isFile()) {
    console.error(`Input path is neither a file nor a directory: ${inputPath}`);
    process.exit(1);
  }
  return stat.isDirectory() ? 'directory' : 'file';
}

function readAllVMFilesInDirectory(directoryPath) {
  const vmFiles = fs
    .readdirSync(directoryPath) // read all files in the directory
    .filter(file => path.extname(file).toLowerCase() === '.vm') // filter only .vm files
    .map(file => path.join(directoryPath, file)) // get full path of each .vm file
    .sort(); // sort files alphabetically for consistent output

  if (vmFiles.length === 0) {
    console.error(`No .vm files found in directory: ${directoryPath}`);
    process.exit(1);
  }

  return vmFiles;
}

function checkItsVMExtension(filePath) {
  if (path.extname(filePath).toLowerCase() !== '.vm') {
    console.error(`Input file must have .vm extension: ${filePath}`);
    process.exit(1);
  }
}

function createOutputDirectoryIfNotExists(directoryName) {
  const outputDir = path.resolve(process.cwd(), directoryName);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  return outputDir;
}

function createOutputPath(outputDirectory, baseName) {
  return path.join(outputDirectory, `${baseName}.asm`);
}

function translateVMFile(vmFilePath, writer) {
  // more commands -> advance -> read command type -> write to output file
  const parser = Parser.fromFile(vmFilePath);
  writer.setFileName(path.basename(vmFilePath, '.vm'));

  while (parser.hasMoreCommands()) {
    parser.advance();
    const commandType = parser.commandType();

    switch (commandType) {
      case 'C_PUSH':
      case 'C_POP':
        writer.writePushPop(
          commandType,
          parser.arg1(),
          parser.arg2()
        );
        break;

      case 'C_ARITHMETIC':
        writer.writeArithmetic(parser.arg1());
        break;

      default:
        break;
    }
  }
}


validatePathIsProvided();
validatePathExists();
const pathType = checkPathOrDirectory();

let vmFiles = [];
let outputBaseName = '';

if (pathType === 'directory') {
  vmFiles = readAllVMFilesInDirectory(inputPath);
  outputBaseName = path.basename(inputPath); // helper to name the output file
} else if (pathType === 'file') { // if it's a file
  checkItsVMExtension(inputPath);

  vmFiles = [inputPath];
  outputBaseName = path.basename(inputPath, '.vm');
}

const outputDirectory = createOutputDirectoryIfNotExists('out');
const outputPath = createOutputPath(outputDirectory, outputBaseName);
const assemblyWriter = new CodeWriter(outputPath);

for (const vmFilePath of vmFiles) {
  translateVMFile(vmFilePath, assemblyWriter);
}

assemblyWriter.close();
console.log(`${outputBaseName}.asm compiled from: ${inputPath}`);