// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract CropInsurance is Ownable, ReentrancyGuard {
    enum ClaimStatus { Pending, Approved, Rejected }

    struct Farmer {
        string name;
        string location;
        uint256 landSize;      // in acres (e.g. 250 = 2.50 acres)
        bool isRegistered;
        uint256 registeredAt;
    }

    struct Claim {
        address farmer;
        string reportIPFSHash;
        bytes32 reportHash;
        uint256 cropValue;
        ClaimStatus status;
        uint256 timestamp;
    }

    uint256 public claimCount;
    uint256 public farmerCount;
    uint256 public maxClaimAmount = 10 ether;

    mapping(address => Farmer) public farmers;
    mapping(uint256 => Claim) public claims;
    mapping(address => uint256) public farmerClaimCount;

    uint256 public constant MAX_CLAIMS_PER_FARMER = 5;
    uint256 public constant CLAIM_COOLDOWN = 30 days;
    mapping(address => uint256) public lastClaimTime;

    event FarmerRegistered(address indexed farmer, string name, string location);
    event ClaimFiled(uint256 indexed claimId, address indexed farmer, bytes32 reportHash, uint256 cropValue);
    event ClaimApproved(uint256 indexed claimId, address indexed farmer, uint256 amount);
    event ClaimRejected(uint256 indexed claimId, address indexed farmer);
    event MaxClaimAmountUpdated(uint256 newAmount);

    constructor() Ownable(msg.sender) {}

    // ── FARMER REGISTRATION ──

    function registerFarmer(
        string calldata _name,
        string calldata _location,
        uint256 _landSize
    ) external {
        require(!farmers[msg.sender].isRegistered, "Already registered");
        require(bytes(_name).length > 0, "Name required");
        require(bytes(_location).length > 0, "Location required");
        require(_landSize > 0, "Land size must be > 0");

        farmers[msg.sender] = Farmer({
            name: _name,
            location: _location,
            landSize: _landSize,
            isRegistered: true,
            registeredAt: block.timestamp
        });

        farmerCount++;
        emit FarmerRegistered(msg.sender, _name, _location);
    }

    function getFarmer(address _farmer) external view returns (Farmer memory) {
        return farmers[_farmer];
    }

    // ── FARMER ACTIONS ──

    function fileClaim(
        string calldata _ipfsHash,
        bytes32 _reportHash,
        uint256 _cropValue
    ) external returns (uint256) {
        require(farmers[msg.sender].isRegistered, "Not a registered farmer");
        require(bytes(_ipfsHash).length > 0, "IPFS hash required");
        require(_reportHash != bytes32(0), "Report hash required");
        require(_cropValue > 0, "Crop value must be > 0");
        require(_cropValue <= maxClaimAmount, "Exceeds max claim amount");
        require(farmerClaimCount[msg.sender] < MAX_CLAIMS_PER_FARMER, "Too many claims");
        require(
            block.timestamp >= lastClaimTime[msg.sender] + CLAIM_COOLDOWN,
            "Claim cooldown active. Wait 30 days."
        );

        claimCount++;
        farmerClaimCount[msg.sender]++;
        lastClaimTime[msg.sender] = block.timestamp;

        claims[claimCount] = Claim({
            farmer: msg.sender,
            reportIPFSHash: _ipfsHash,
            reportHash: _reportHash,
            cropValue: _cropValue,
            status: ClaimStatus.Pending,
            timestamp: block.timestamp
        });

        emit ClaimFiled(claimCount, msg.sender, _reportHash, _cropValue);
        return claimCount;
    }

    // ── INSURER ACTIONS ──

    function approveClaim(uint256 _claimId) external payable onlyOwner nonReentrant {
        Claim storage claim = claims[_claimId];
        require(claim.farmer != address(0), "Claim does not exist");
        require(claim.status == ClaimStatus.Pending, "Already resolved");
        require(msg.value == claim.cropValue, "Must send exact crop value");

        claim.status = ClaimStatus.Approved;

        (bool sent, ) = payable(claim.farmer).call{value: msg.value}("");
        require(sent, "ETH transfer failed");

        emit ClaimApproved(_claimId, claim.farmer, msg.value);
    }

    function rejectClaim(uint256 _claimId) external onlyOwner {
        Claim storage claim = claims[_claimId];
        require(claim.farmer != address(0), "Claim does not exist");
        require(claim.status == ClaimStatus.Pending, "Already resolved");

        claim.status = ClaimStatus.Rejected;
        emit ClaimRejected(_claimId, claim.farmer);
    }

    // ── ADMIN ──

    function setMaxClaimAmount(uint256 _newMax) external onlyOwner {
        require(_newMax > 0, "Max must be > 0");
        maxClaimAmount = _newMax;
        emit MaxClaimAmountUpdated(_newMax);
    }

    function deposit() external payable onlyOwner {}

    function withdrawFunds(uint256 _amount) external onlyOwner nonReentrant {
        require(_amount <= address(this).balance, "Insufficient balance");
        (bool sent, ) = payable(owner()).call{value: _amount}("");
        require(sent, "Withdrawal failed");
    }

    // ── VIEWS ──

    function getClaim(uint256 _claimId) external view returns (Claim memory) {
        require(claims[_claimId].farmer != address(0), "Claim does not exist");
        return claims[_claimId];
    }

    function isRegistered(address _farmer) external view returns (bool) {
        return farmers[_farmer].isRegistered;
    }

    function getContractBalance() external view returns (uint256) {
        return address(this).balance;
    }

    receive() external payable {}
}