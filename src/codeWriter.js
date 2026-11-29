const fs = require('fs');

class CodeWriter {
  constructor(outputPath) {
    this.outputFile = fs.createWriteStream(outputPath, { flags: "w" });
    this.labelCounter = 0;
    this.currentFunction = "";
  }

  binaryMap = {
    add: `M=D+M`,
    sub: `M=M-D`,
    and: `M=D&M`,
    or: `M=D|M`,
  };

  unaryMap = {
    neg: `M=-M`,
    not: `M=!M`,
  };

  comparisonMap = {
    eq: "D;JEQ",
    gt: "D;JGT",
    lt: "D;JLT",
  };

  segmentsMap = {
    local: "LCL",
    argument: "ARG",
    this: "THIS",
    that: "THAT",
    pointer: "3",
    temp: "5",
  };

  _incrementSP() {
    return `@SP\nM=M+1`;
  }

  _decrementSP() {
    return `@SP\nM=M-1`;
  }

  _writeBinaryArithmetic(operation) {
    // dry for add, sub, and, or
    let assembly = "";
    assembly += this._decrementSP();
    assembly += "\n";
    assembly += `A=M\nD=M\n`;
    assembly += this._decrementSP();
    assembly += "\n";
    assembly += `A=M\n`;
    assembly += `${operation}\n`;
    assembly += this._incrementSP() + "\n";
    return assembly;
  }

  _writeUnaryArithmetic(operation) {
    // dry for neg, not
    let assembly = "";
    assembly += this._decrementSP();
    assembly += "\n";
    assembly += `A=M\n`;
    assembly += `${operation}\n`;
    assembly += this._incrementSP() + "\n";
    return assembly;
  }

  _writeComparisonArithmetic(operation) {
    // dry for eq, gt, lt
    let assembly = "";

    const labelTrue = `TRUE_IF_${this.labelCounter}`;
    const labelEnd = `END_IF${this.labelCounter}`;

    this.labelCounter += 1;

    assembly += this._decrementSP() + "\n"; // pick y
    assembly += "A=M\nD=M\n"; // D = y | y = top of stack
    assembly += this._decrementSP() + "\n"; // pick x
    assembly += "A=M\n"; // A = address of x
    assembly += "D=M-D\n"; // D = x - y

    assembly += `@${labelTrue}\n`;
    assembly += `${operation}\n`; // jump to TRUE_IF_X if condition is true

    assembly += `@SP\nA=M\nM=0\n`; // condition false = push 0
    assembly += `@${labelEnd}\n`;
    assembly += `0;JMP\n`; // jump to end

    assembly += `(${labelTrue})\n`; // if condition is true, push -1 (true) to stack
    assembly += `@SP\nA=M\nM=-1\n`; // condition true = push -1
    assembly += `(${labelEnd})\n`;

    assembly += this._incrementSP() + "\n"; // after write result

    return assembly;
  }

  _writeArgPlacement(segment) {
    let assembly = "";
    assembly += `@${segment}\nD=M\n@SP\nA=M\nM=D\n@SP\nM=M+1\n`; // push segment
    return assembly;
  }

  _writeRestoreSegment(segment) {
    let assembly = "";
    assembly += `@R13\nM=M-1\nA=M\nD=M\n@${segment}\nM=D\n`; // restore segment
    return assembly;
  }

  setFileName(fileName) {
    this.fileName = fileName;
  }

  writeArithmetic(command) {
    // command type -> assembly equivalent
    this.outputFile.write(`// ${command}\n`);

    switch (command) {
      case "add": // binary operations -> pop 2 values, perform operation and push result
      case "sub":
      case "and":
      case "or": {
        this.outputFile.write(
          this._writeBinaryArithmetic(this.binaryMap[command]),
        );
        break;
      }

      case "neg": // unary operations -> pop 1 value, perform operation and push result
      case "not": {
        this.outputFile.write(
          this._writeUnaryArithmetic(this.unaryMap[command]),
        );
        break;
      }

      case "eq": // comparison operations -> pop 2 values, perform operation and push true (-1) or false (0)
      case "gt":
      case "lt":
        {
          this.outputFile.write(
            this._writeComparisonArithmetic(this.comparisonMap[command]),
          );
        }
        break;

      default:
        break;
    }
  }

  writePushPop(command, segment, index) {
    // command type -> assembly equivalent
    let assemblyCommand = `${command} ${segment} ${index}`;
    this.outputFile.write(`// ${assemblyCommand}\n`);

    switch (command) {
      case "C_PUSH":
        const pushStack = `@SP\nA=M\nM=D\n`;
        const incPointer = this._incrementSP();
        let assembly = "";

        switch (segment) {
          case "constant":
            const pushConstant = `@${index}\nD=A\n`;
            assembly = `${pushConstant}${pushStack}${incPointer}\n`;
            break;

          case "local":
          case "argument":
          case "this":
          case "that":
            const segmentPointer = this.segmentsMap[segment];
            const loadValue = `@${segmentPointer}\nD=M\n@${index}\nD=D+A\nA=D\nD=M\n`;
            assembly = `${loadValue}${pushStack}${incPointer}\n`;
            break;

          case "temp":
          case "pointer":
            const baseAddress = parseInt(this.segmentsMap[segment]);
            const target = baseAddress + parseInt(index);
            assembly = `@${target}\nD=M\n${pushStack}${incPointer}\n`;
            break;

          case "static":
            const symbol = `@${this.fileName}.${index}\n`;
            assembly = `${symbol}D=M\n${pushStack}${incPointer}\n`;
            break;

          default:
            break;
        }
        this.outputFile.write(assembly);
        break;

      case "C_POP":
        let assemblyPop = "";
        const popToD = `@SP\nM=M-1\nA=M\nD=M\n`; // pop value to D

        switch (segment) {
          case "local":
          case "argument":
          case "this":
          case "that":
            const segmentPointer = this.segmentsMap[segment];
            const computeAddress = `@${segmentPointer}\nD=M\n@${index}\nD=D+A\n@R13\nM=D\n`; // compute target address and store in R13
            assemblyPop = `${computeAddress}${popToD}@R13\nA=M\nM=D\n`; // pop value to target address
            break;

          case "temp": // 5
          case "pointer": // 3. This and That
            const baseAddress = parseInt(this.segmentsMap[segment]);
            const target = baseAddress + parseInt(index);
            assemblyPop = `${popToD}@${target}\nM=D\n`; // pop value to target address
            break;

          case "static":
            assemblyPop = `${popToD}@${this.fileName}.${index}\nM=D\n`; // pop value to static variable
            break;

          default:
            break;
        }
        this.outputFile.write(assemblyPop);
        break;

      default:
        break;
    }
  }

  writeInit() {
    let assembly = "";
    assembly += `@256\nD=A\n@SP\nM=D\n`; // set SP to 256
    this.outputFile.write(assembly);
    this.writeCall("Sys.init", 0); // call Sys.init
  }

  writeCall(functionName, numArgs) {
    // stack frame for the called function
    const returnLabel = `RETURN_ADDRESS_${this.labelCounter}`;
    this.labelCounter += 1;

    let assembly = "";
    // 1. Push return address
    assembly += `@${returnLabel}\nD=A\n@SP\nA=M\nM=D\n@SP\nM=M+1\n`;
    // 2. Push LCL, ARG, THIS, THAT
    for (const segment of ["LCL", "ARG", "THIS", "THAT"]) {
      assembly += this._writeArgPlacement(segment);
    }
    // 3. Reposition ARG
    assembly += `@SP\nD=M\n@${numArgs + 5}\nD=D-A\n@ARG\nM=D\n`; // ARG = SP - n - 5
    // 4. Reposition LCL
    assembly += `@SP\nD=M\n@LCL\nM=D\n`; // LCL = SP
    // 5. Transfer control to the called function
    assembly += `@${functionName}\n0;JMP\n`; // goto functionName
    // 6. Declare a label for the return address
    assembly += `(${returnLabel})\n`; // (return address label)

    this.outputFile.write(assembly);
  }

  writeFunction(functionName, numLocals) {
    this.currentFunction = functionName;
    let assembly = "";
    assembly += `(${functionName})\n`; // declare function label
    for (let i = 0; i < numLocals; i++) {
      assembly += `@0\nD=A\n@SP\nA=M\nM=D\n@SP\nM=M+1\n`; // initialize local variables to 0
    }
    this.outputFile.write(assembly);
  }

  writeReturn() {
    let assembly = "";
    // where ends the current function's frame
    assembly += `@LCL\nD=M\n@R13\nM=D\n`; // R13 = FRAME
    // line where previous function will return to
    assembly += `@5\nA=D-A\nD=M\n@R14\nM=D\n`; // R14 = RET
    // pop stack top to *ARG
    assembly += `@SP\nM=M-1\nA=M\nD=M\n@ARG\nA=M\nM=D\n`; // *ARG = pop()
    // reposition SP of the caller
    assembly += `@ARG\nD=M+1\n@SP\nM=D\n`; // SP = ARG + 1
    // restore THAT, THIS, ARG, LCL
    for (const segment of ["THAT", "THIS", "ARG", "LCL"]) {
      assembly += this._writeRestoreSegment(segment);
    }
    // goto where the previous function will return to
    assembly += `@R14\nA=M\n0;JMP\n`; // goto RET

    this.outputFile.write(assembly);
  }

  writeLabel(label) {
    let assembly = "";
    const scopedLabel = this.currentFunction ? `${this.currentFunction}$${label}` : label;
    assembly += `(${scopedLabel})\n`; // declare label
    this.outputFile.write(assembly);
  }

  writeGoto(label) {
    let assembly = "";
    const scopedLabel = this.currentFunction ? `${this.currentFunction}$${label}` : label;
    assembly += `@${scopedLabel}\n0;JMP\n`; // unconditional jump to label
    this.outputFile.write(assembly);
  }

  writeIf(label) {
    let assembly = "";
    const scopedLabel = this.currentFunction ? `${this.currentFunction}$${label}` : label;
    assembly += `@SP\nAM=M-1\nD=M\n`; // pop top value into D
    assembly += `@${scopedLabel}\nD;JNE\n`; // jump if value is not zero
    this.outputFile.write(assembly);
  }

  close() {
    this.outputFile.end();
  }
}

module.exports = CodeWriter;