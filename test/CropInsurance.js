const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CropInsurance (with Registration)", function () {
  let contract, insurer, farmer, attacker;

  beforeEach(async function () {
    [insurer, farmer, attacker] = await ethers.getSigners();
    const CropInsurance = await ethers.getContractFactory("CropInsurance");
    contract = await CropInsurance.deploy();
  });

  const register = (signer) =>
    contract.connect(signer).registerFarmer("John", "Punjab", 250);

  const sampleClaim = () => ({
    ipfsHash: "QmTestHash123",
    reportHash: ethers.keccak256(ethers.toUtf8Bytes("test report")),
    cropValue: ethers.parseEther("1.0"),
  });

  it("Deployer is owner (insurer)", async function () {
    expect(await contract.owner()).to.equal(insurer.address);
  });

  it("Farmer can register", async function () {
    await register(farmer);
    const f = await contract.getFarmer(farmer.address);
    expect(f.isRegistered).to.be.true;
    expect(f.name).to.equal("John");
  });

  it("Cannot register twice", async function () {
    await register(farmer);
    await expect(register(farmer)).to.be.revertedWith("Already registered");
  });

  it("Unregistered farmer cannot file claim", async function () {
    const { ipfsHash, reportHash, cropValue } = sampleClaim();
    await expect(
      contract.connect(farmer).fileClaim(ipfsHash, reportHash, cropValue)
    ).to.be.revertedWith("Not a registered farmer");
  });

  it("Registered farmer can file claim", async function () {
    await register(farmer);
    const { ipfsHash, reportHash, cropValue } = sampleClaim();
    await contract.connect(farmer).fileClaim(ipfsHash, reportHash, cropValue);
    const claim = await contract.getClaim(1);
    expect(claim.farmer).to.equal(farmer.address);
    expect(claim.status).to.equal(0);
  });

  it("Rejects claim exceeding max amount", async function () {
    await register(farmer);
    const { ipfsHash, reportHash } = sampleClaim();
    await expect(
      contract.connect(farmer).fileClaim(ipfsHash, reportHash, ethers.parseEther("999"))
    ).to.be.revertedWith("Exceeds max claim amount");
  });

  it("Rejects claim with empty IPFS hash", async function () {
    await register(farmer);
    const { reportHash, cropValue } = sampleClaim();
    await expect(
      contract.connect(farmer).fileClaim("", reportHash, cropValue)
    ).to.be.revertedWith("IPFS hash required");
  });

  it("Insurer approves with exact ETH and farmer receives it", async function () {
    await register(farmer);
    const { ipfsHash, reportHash, cropValue } = sampleClaim();
    await contract.connect(farmer).fileClaim(ipfsHash, reportHash, cropValue);
    const before = await ethers.provider.getBalance(farmer.address);
    await contract.connect(insurer).approveClaim(1, { value: cropValue });
    const after = await ethers.provider.getBalance(farmer.address);
    expect(after).to.be.greaterThan(before);
    const claim = await contract.getClaim(1);
    expect(claim.status).to.equal(1);
  });

  it("Rejects approval with wrong ETH amount", async function () {
    await register(farmer);
    const { ipfsHash, reportHash, cropValue } = sampleClaim();
    await contract.connect(farmer).fileClaim(ipfsHash, reportHash, cropValue);
    await expect(
      contract.connect(insurer).approveClaim(1, { value: ethers.parseEther("0.5") })
    ).to.be.revertedWith("Must send exact crop value");
  });

  it("Non-owner cannot approve or reject", async function () {
    await register(farmer);
    const { ipfsHash, reportHash, cropValue } = sampleClaim();
    await contract.connect(farmer).fileClaim(ipfsHash, reportHash, cropValue);
    await expect(
      contract.connect(attacker).approveClaim(1, { value: cropValue })
    ).to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount");
    await expect(
      contract.connect(attacker).rejectClaim(1)
    ).to.be.revertedWithCustomError(contract, "OwnableUnauthorizedAccount");
  });

  it("Cannot resolve an already resolved claim", async function () {
    await register(farmer);
    const { ipfsHash, reportHash, cropValue } = sampleClaim();
    await contract.connect(farmer).fileClaim(ipfsHash, reportHash, cropValue);
    await contract.connect(insurer).rejectClaim(1);
    await expect(
      contract.connect(insurer).rejectClaim(1)
    ).to.be.revertedWith("Already resolved");
  });

  it("Insurer can update max claim amount", async function () {
    await contract.connect(insurer).setMaxClaimAmount(ethers.parseEther("5"));
    expect(await contract.maxClaimAmount()).to.equal(ethers.parseEther("5"));
  });

  it("farmerCount increments on registration", async function () {
    expect(await contract.farmerCount()).to.equal(0);
    await register(farmer);
    expect(await contract.farmerCount()).to.equal(1);
  });
});