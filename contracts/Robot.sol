pragma solidity ^0.4.0;

contract RobotContract
{
  enum Status { Pending, Travelling, Cleaning, Charging, Done }

  struct Request {
    uint id;
    uint timestamp;
    Status status;
    uint time;
    address user;
    
  }

  event NewJob (
    uint timestamp,
    Status status,
    uint time,
    address user
  );

  event StatusChange (
    uint id,
    Status status,
    Status previous_status
  );

  address owner;
  uint public pricePerMinute;
  Request[] public requests;
  
  modifier onlyOwner {
    if (msg.sender == owner) {
      _;
    }
  }
  
  // Constructor
  function RobotContract() {
    owner = msg.sender;
    pricePerMinute = 100 finney;  
  }
  
  function getRequestById(uint id) constant returns (uint timestamp, Status status, uint time, address user) {
    timestamp = requests[id].timestamp;
    status    = requests[id].status;
    time      = requests[id].time;
    user      = requests[id].user;
  }

  function setPricePerMinute(uint price) onlyOwner {
    pricePerMinute = price;
  }

  function getCurrentRequestId () constant returns (uint) {
    for (uint i = 0; i < requests.length; i++) {
      if (requests[i].status != Status.Done) {
        return requests[i].id;
      }
    }

    throw;
  }

  function setRequestStatus (uint id, Status status) {
    Status previous_status = requests[id].status;
    requests[id].status = status;

    StatusChange(id, status, previous_status);
  }

  function getTotalNumberOfRequests () constant returns (uint total) {
    return requests.length;
  }
  
  function newJob (uint durationInSeconds) payable {
    if (msg.value < (pricePerMinute / 60.0) * durationInSeconds) {
      throw;
    }

    Request memory request;

    request.id = requests.length;
    request.timestamp = now;
    request.status = Status.Pending;
    request.time = durationInSeconds; 
    request.user = msg.sender; 

    requests.push(request);

    NewJob(request.timestamp, request.status, request.time, request.user);
  }
  
  function withdrawFunds(uint amount) onlyOwner {
    owner.transfer(amount);
  }
}