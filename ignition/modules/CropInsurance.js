const { buildModule } = require("@nomicfoundation/hardhat-ignition/modules");

module.exports = buildModule("CropInsuranceModule", (m) => {
  const cropInsurance = m.contract("CropInsurance");
  return { cropInsurance };
});