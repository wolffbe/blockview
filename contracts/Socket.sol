pragma solidity ^0.4.0;

contract SocketContract
{
  enum Status { Disabled, Enabled, RefundPending }

  address public owner;
  address public customer;

  uint public pricePerWattMinute;
  uint public deposit;
  Status public status;

  event StatusChange (
    Status status,
    Status previous_status,
    uint refund
  );

  modifier onlyOwner {
    if (msg.sender == owner) {
      _;
    } else {
      throw;
    }
  }

  modifier onlyCustomer {
    if (msg.sender == customer) {
      _;
    } else {
      throw;
    }
  }

  function SocketContract() {
    owner = msg.sender;
    pricePerWattMinute = 0.01 ether;  
  }

  function _change_status(Status new_status, uint refund) private {
    Status previous_status = status;
    status = new_status;

    StatusChange(status, previous_status, refund);
  }

  function enable() payable {
    if (status != Status.Disabled) {
      throw;
    }

    customer = msg.sender;
    deposit = msg.value;
    _change_status(Status.Enabled, 0);
  }

  function disable() onlyCustomer {
    if (status != Status.Enabled) {
      throw;
    }

    _change_status(Status.RefundPending, 0);
  }

  function outOfFunds() onlyOwner {
    if (status != Status.Enabled) {
      throw;
    }

    _change_status(Status.Disabled, 0);
  }

  function refund(uint wattMinutesUsed) onlyOwner {
    if (status != Status.RefundPending) {
      throw;
    }

    uint depositUsed = wattMinutesUsed * pricePerWattMinute;
    uint refund = deposit - depositUsed;

    customer.transfer(refund);
    _change_status(Status.Disabled, refund);
  }

  function setPricePerWattMinute(uint newPrice) onlyOwner {
    pricePerWattMinute = newPrice;
  }

  function withdrawFunds(uint amount) onlyOwner {
    owner.transfer(amount);
  }
}